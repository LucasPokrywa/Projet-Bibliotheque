import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { DatabaseService } from '../database.service.js';
import { BibliothequeService } from '../bibliotheque/bibliotheque.service.js';
import { CoverService } from './cover.service.js';
import { IsbnService } from './isbn.service.js';
import { ExternalService } from './external.service.js';
import { ConfirmEditionDto, SearchDto } from './dto/external.dto.js';

const { execute } = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock('node:child_process', async () => {
  const { promisify } = await import('node:util');
  return { execFile: Object.assign(vi.fn(), { [promisify.custom]: execute }) };
});

function fixture() {
  execute.mockReset();
  const tx = {
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn().mockResolvedValue([]),
    livres: { create: vi.fn().mockResolvedValue({ id: 5 }) },
    bibliotheque: { create: vi.fn() },
  };
  const db = {
    $transaction: (fn: (client: typeof tx) => unknown) => fn(tx),
  } as unknown as DatabaseService;
  const service = new ExternalService(db, new BibliothequeService(db), new IsbnService(db), new CoverService(db));
  return { tx, service };
}

it('refuse les recherches invalides', async () => {
  for (const query of [{ title: '  ' }, { title: '!!!' }, { title: 'Zola', page: '0' }]) {
    expect(await validate(plainToInstance(SearchDto, query))).not.toHaveLength(0);
  }
});

it('partage le cache entre pages sans enregistrer puis ajoute l’édition choisie', async () => {
  const { service, tx } = fixture();
  const items = Array.from({ length: 11 }, (_, i) => ({ title: 'Germinal', publisher: String(i),
    isbn10: i === 10 ? '2070612759' : undefined,
  }));
  execute.mockResolvedValue({ stdout: JSON.stringify({ items, more: false }) });
  const first = await service.search({ title: 'Germinal', page: 1 });
  expect(first.items).toHaveLength(10);
  expect(first.more).toBe(true);
  const second = await service.search({ title: 'germinal', page: 2 });
  expect(execute).toHaveBeenCalledTimes(1);
  expect(tx.livres.create).not.toHaveBeenCalled();
  const edition = second.items[0];
  await service.confirm(1, plainToInstance(ConfirmEditionDto, {
    title: edition.title, author: 'Émile Zola', isbn: edition.isbn10,
  }));
  expect(tx.livres.create).toHaveBeenCalledWith({ data: {
    titre: 'Germinal', auteur: 'Émile Zola', isbn: '9782070612758', date_publication: null,
  } });
  expect(tx.bibliotheque.create).toHaveBeenCalledWith(expect.objectContaining({
    data: { utilisateur_id: 1, livre_id: 5 },
  }));
});

it('réutilise la fiche ISBN-10 et signale le doublon', async () => {
  const { service, tx } = fixture();
  tx.$queryRaw.mockResolvedValue([{ id: 9 }]);
  tx.bibliotheque.create.mockRejectedValue({ code: 'P2002' });
  await expect(service.confirm(1, { title: 'Germinal', author: 'Zola', isbn: '9782070612758' }))
    .rejects.toMatchObject({ status: 409 });
  expect(tx.$queryRaw).toHaveBeenCalledWith(expect.anything(), '9782070612758', '2070612759');
  expect(tx.livres.create).not.toHaveBeenCalled();
});

it('ne conserve pas les erreurs Google Books', async () => {
  const { service } = fixture();
  execute.mockResolvedValueOnce({ stdout: '{"error":429}' }).mockRejectedValueOnce(new Error());
  for (const status of [429, 503]) {
    await expect(service.search({ title: 'Germinal', page: 1 })).rejects.toMatchObject({ status });
  }
});
