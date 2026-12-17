import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthService } from './auth/auth.service.js';
import { ProblemDetailsFilter } from './common/problem-details.filter.js';
import { DatabaseService } from './database.service.js';
import { ExportController } from './v1/export.controller.js';
import { ExportService } from './export.service.js';
import { csv } from './csv.js';

describe('Exports', () => {
  let app: INestApplication;
  let permission = 0;
  let now = 0;
  const hourMs = 60 * 60 * 1000;
  const livre = { titre: 'Été, "ici"\nParis', auteur: '=1+2', isbn: '0012345678', date_publication: null };
  const entry = { id: 8, utilisateur_id: 7, livre_id: 3, lu: false };
  const users = vi.fn().mockResolvedValue([{ id: 7, pseudo: 'Alice' }]);
  const library = vi.fn().mockResolvedValue([{ ...entry, livre }]);
  const personal = '/v1/bibliotheque/export';
  const admin = '/v1/admin/export/';
  const get = (path: string, token = 'test') => request(app.getHttpServer()).get(path).set('Cookie', `bibliotheque_session=${token}`);

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ExportController],
      providers: [
        ExportService,
        { provide: AuthService, useValue: { authenticate: (token: string) => ({ userId: token === 'other-account' ? 42 : 7, sessionId: token }) } },
        { provide: DatabaseService, useValue: {
          utilisateurs: { findUnique: () => ({ permission }), findMany: users },
          bibliotheque: { findMany: library },
          livres: { findMany: () => [] },
        } },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalFilters(new ProblemDetailsFilter());
    await app.init();
  });
  afterAll(async () => { await app.close(); });
  beforeEach(() => {
    permission = 0;
    now += hourMs;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('exige une session', async () => {
    for (const path of [personal, admin + 'livres']) {
      await request(app.getHttpServer()).get(path + '?format=json').expect(401);
    }
  });

  it('limite les lignes au compte connecté et conserve les types', async () => {
    await get(personal + '?format=json&utilisateur_id=42')
      .expect('Cache-Control', 'no-store')
      .expect('Content-Disposition', /attachment; filename="ma_bibliotheque_.*\.json"/)
      .expect(200, [{ ...entry, ...livre }]);
    expect(library).toHaveBeenCalledWith(expect.objectContaining({ where: { utilisateur_id: 7 } }));
  });

  it('échappe les cellules et conserve les ISBN', async () => {
    const response = await get(personal + '?format=csv').expect('Content-Type', /text\/csv/).expect(200);
    expect(response.text).toBe('id,utilisateur_id,livre_id,lu,titre,auteur,isbn,date_publication\r\n' +
      `8,7,3,false,"Été, ""ici""\nParis","'=1+2","0012345678",\r\n`);
    for (const prefix of ['=', ' +', '-', '@', '\t', '\r', '\n', '\uFEFF=']) {
      expect(csv(['x'], [{ x: prefix + '1' }])).toContain(`"'${prefix}1"`);
    }
  });

  it('relit les droits et sélectionne uniquement les champs publics', async () => {
    const path = admin + 'utilisateurs?format=json&permission=1';
    await get(path).expect(403);
    permission = 1;
    const response = await get(path).expect(200);
    expect(response.text).not.toContain('mot_de_passe');
    expect(users).toHaveBeenCalledWith(expect.objectContaining({
      select: { id: true, pseudo: true, email: true, permission: true, date_inscription: true },
    }));
    permission = 0;
    await get(path).expect(403);
  });

  it('accepte les tables vides et refuse les autres tables et formats', async () => {
    permission = 1;
    await get(admin + 'livres?format=json').expect(200, []);
    now += hourMs;
    await get(admin + 'livres?format=csv').expect(200, 'id,titre,auteur,isbn,date_publication\r\n');
    await get(admin + 'sessions?format=json').expect(400);
    await get(admin + 'livres?format=zip').expect(400);
    await get(personal).expect(400);
  });

  it('partage le quota entre formats, routes et sessions du même compte pendant une heure', async () => {
    permission = 1;
    await get(personal + '?format=csv').expect(200);
    await get(admin + 'livres?format=json', 'new-session').expect(429).expect('Retry-After', '3600');
    await get(personal + '?format=json', 'other-account').expect(200);
    now += hourMs - 1000;
    await get(personal + '?format=json').expect(429).expect('Retry-After', '1');
    now += 1000;
    await get(admin + 'livres?format=json').expect(200);
  });

  it('annule la réservation si la génération échoue', async () => {
    library.mockRejectedValueOnce(new Error('Base indisponible'));
    await get(personal + '?format=json').expect(500);
    await get(personal + '?format=json').expect(200);
  });
});
