import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { DatabaseService } from '../database.service.js';
import { BibliothequeService } from '../bibliotheque/bibliotheque.service.js';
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
  const service = new ExternalService(db, new BibliothequeService(db), new IsbnService(db));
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
    date_partielle: null, editeur: null,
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

it('conserve le mode alternatif, déduplique et reclasse les éditions non affichées', async () => {
  const { service } = fixture();
  const items = Array.from({ length: 40 }, (_, rank) => ({
    title: String(rank), rank, isbn10: rank === 0 ? '2070612759' : undefined,
  }));
  execute.mockResolvedValueOnce({ stdout: JSON.stringify({ items, alternative: true, more: true }) })
    .mockResolvedValueOnce({ stdout: JSON.stringify({ more: false, items: [
      { title: 'doublon', rank: 0, isbn13: '9782070612758' }, { title: 'Germinal', rank: 0 },
    ] }) });
  const page = (n: number) => service.search({ title: 'Germnal', page: n });
  const first = await page(1);
  expect((await page(4)).items[0].title).toBe('Germinal');
  expect(await page(1)).toEqual(first);
  expect((await page(5)).items).toHaveLength(1);
  expect(execute).toHaveBeenCalledTimes(2);
  expect(execute.mock.calls[1][1][1]).toBe('["germnal","",40,true]');
});

it('expire le cache après cinq minutes', async () => {
  const { service } = fixture();
  const query = { title: 'Roman', page: 1 };
  execute.mockResolvedValue({ stdout: '{"items":[],"more":false}' });
  vi.useFakeTimers();
  try {
    await service.search(query);
    vi.advanceTimersByTime(300000);
    await service.search(query);
    expect(execute).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it('préserve la précision des dates et refuse les dates impossibles', async () => {
  for (const publishedDate of ['2024', '2024-02', '2024-02-29', '2023-02-29', '2024-13']) {
    const dto = plainToInstance(ConfirmEditionDto, { title: 'Roman', author: 'Auteur', publishedDate });
    expect((await validate(dto)).length === 0).toBe(!['2023-02-29', '2024-13'].includes(publishedDate));
  }
});

it('exige un accord et une correspondance unique sans ISBN', async () => {
  const { service, tx } = fixture();
  const dto = { title: 'Roman', author: 'Auteur' };
  tx.$queryRaw.mockResolvedValue([{ id: 2 }]);
  await expect(service.confirm(1, dto)).rejects.toMatchObject({ status: 409 });
  expect(await service.confirm(1, { ...dto, reuse: true })).toEqual({ id: 2 });
  tx.$queryRaw.mockResolvedValue([{ id: 2 }, { id: 3 }]);
  await expect(service.confirm(1, { ...dto, reuse: true })).rejects.toMatchObject({ status: 409 });
  expect(tx.livres.create).not.toHaveBeenCalled();
});

it('reconstruit la page 9 à froid et après expiration comme en navigation continue', async () => {
  vi.useFakeTimers();
  try {
    const { service } = fixture();
    execute.mockImplementation((_file: string, [, query]: string[]) => {
      const offset = Number(JSON.parse(query)[2]);
      const items = Array.from({ length: 40 }, (_, i) => ({
        title: String(offset && !i ? 0 : offset + i), rank: -offset + i,
      }));
      return { stdout: JSON.stringify({ items, more: true }) };
    });
    const page = (page: number) => service.search({ title: 'Roman', page });
    const direct = await page(9);
    expect(direct.items).toHaveLength(10);
    expect(execute).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(300001);
    expect(await page(9)).toEqual(direct);
    expect(execute).toHaveBeenCalledTimes(6);
    vi.advanceTimersByTime(300001);
    const titles: string[] = [];
    for (let n = 1; n <= 9; n++) {
      const result = await page(n);
      titles.push(...result.items.map(item => item.title));
      if (n === 9) expect(result).toEqual(direct);
    }
    expect(new Set(titles).size).toBe(90);
  } finally {
    vi.useRealTimers();
  }
});

it('borne les appels même si Google répète le même bloc', async () => {
  const { service } = fixture();
  execute.mockResolvedValue({ stdout: '{"items":[{"title":"Roman","rank":0}],"more":true}' });
  expect(await service.search({ title: 'Roman', page: 9 })).toEqual({ items: [], more: false });
  expect(execute).toHaveBeenCalledTimes(12);
});

it('arrête la pagination à 400 éditions sans perdre les premières pages', async () => {
  const { service } = fixture();
  for (let offset = 0; offset < 400; offset += 40) {
    const items = Array.from({ length: 40 }, (_, i) => ({ title: String(offset + i), rank: i }));
    execute.mockResolvedValueOnce({ stdout: JSON.stringify({ items, more: true }) });
  }
  const page = (page: number) => service.search({ title: 'Roman', page });
  const first = await page(1);
  const last = await page(40);
  expect(last.items).toHaveLength(10);
  expect(last.more).toBe(false);
  expect(await page(1)).toEqual(first);
  expect(execute).toHaveBeenCalledTimes(10);
});
