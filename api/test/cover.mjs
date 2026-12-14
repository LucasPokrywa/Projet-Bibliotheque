import assert from 'node:assert/strict';
import { test } from 'node:test';
import { UnprocessableEntityException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../dist/app.module.js';
import { AuthService } from '../dist/auth/auth.service.js';
import { DatabaseService } from '../dist/database.service.js';
import { CoverService } from '../dist/livres/cover.service.js';

const photo = Buffer.from('ffd8ffe0', 'hex');
const timings = { imageToTextMs: 1200, googleBooksMs: 340 };
const result = { title: 'Le Petit Prince', authors: ['Antoine de Saint-Exupéry'], verified: false, timings };
const cookie = (session = 'alice') => ({ Cookie: `bibliotheque_session=${session}` });

await test('Photo authentifiée, proposition sans écriture puis ajout confirmé et idempotent', async () => {
  process.env.JWT_SECRET = 'test-secret-of-at-least-thirty-two-bytes';
  const books = [];
  const library = new Set();
  let transactionCount = 0;
  let calls = 0;
  const db = {
    $queryRaw: async (_query, id) => books.filter(book => id == null || book.id === id),
    $executeRaw: async () => undefined,
    livres: { create: async ({ data }) => {
      assert.equal(data.isbn, null);
      assert.equal(data.titre, result.title);
      assert.equal(data.auteur, result.authors[0]);
      const book = { id: books.length + 1, isbn: data.isbn };
      books.push(book);
      return book;
    } },
    bibliotheque: { upsert: async ({ create }) => library.add(`${create.utilisateur_id}:${create.livre_id}`) },
    $transaction: async (run) => { transactionCount++; return run(db); },
  };
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(DatabaseService).useValue(db)
    .overrideProvider(AuthService).useValue({ authenticate: async (sessionId) => ({ userId: 7, sessionId }) })
    .compile();
  const app = module.createNestApplication();
  app.get(CoverService).runPython = async (image, mode) => {
    if (mode === 'text') {
      const { text } = JSON.parse(image.toString());
      if (text === 'ILLISIBLE') throw new UnprocessableEntityException();
      assert.equal(text, 'Le Petit Prince\nAntoine de Saint-Exupéry');
      return { ...result, verified: true, timings: { imageToTextMs: null, googleBooksMs: 120 } };
    }
    assert.deepEqual(image, photo);
    calls++;
    return result;
  };

  try {
    await app.listen(0, '127.0.0.1');
    const base = `${await app.getUrl()}/v1/livres/cover`;
    const upload = (bytes, headers = cookie()) => {
      const body = new FormData();
      body.append('image', new Blob([bytes], { type: 'image/jpeg' }), 'cover.jpg');
      return fetch(base, { method: 'POST', headers, body });
    };
    const confirm = (body, headers = cookie()) => fetch(`${base}/confirm`, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const text = (body, headers = cookie()) => fetch(`${base}/text`, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const extracted = { text: 'Le Petit Prince\nAntoine de Saint-Exupéry', query: 'Le Petit Prince' };
    assert.equal((await text(extracted, {})).status, 401);
    assert.equal((await text({ ...extracted, text: 'a'.repeat(2001) })).status, 400);
    const unreadable = await text({ text: 'ILLISIBLE', query: '?!!' });
    assert.equal(unreadable.status, 200);
    assert.deepEqual(await unreadable.json(), { match: null });
    const ocrResponse = await text(extracted);
    assert.equal(ocrResponse.status, 200);
    const { match: ocrBook } = await ocrResponse.json();
    assert.equal(ocrBook.verified, true);
    assert.deepEqual(ocrBook.timings, { imageToTextMs: null, googleBooksMs: 120 });
    assert.equal(calls, 0);
    assert.equal((await upload(photo, {})).status, 401);
    assert.equal((await confirm({ confirmation: 'unused' }, { ...cookie(), Origin: 'https://other.example' })).status, 403);
    assert.equal((await upload(Buffer.from('not an image'))).status, 415);
    assert.equal((await upload(Buffer.alloc(3 * 1024 * 1024 + 1))).status, 413);
    assert.equal(calls, 0);
    const recognition = await upload(photo);
    assert.equal(recognition.status, 200);
    assert.equal(recognition.headers.get('cache-control'), 'no-store');
    const { confirmation, ...details } = await recognition.json();
    assert.deepEqual(details, { ...result, existing: [] });
    assert.equal(books.length, 0);
    assert.equal(library.size, 0);
    assert.equal(transactionCount, 0);
    assert.equal((await confirm({ confirmation }, cookie('bob'))).status, 400);
    assert.equal((await confirm({ confirmation: `x${confirmation}` })).status, 400);
    assert.equal((await confirm({ confirmation, isbn: '9782070612758' })).status, 400);
    assert.equal(transactionCount, 0);
    for (const token of [ocrBook.confirmation, confirmation]) {
      const confirmed = await confirm({ confirmation: token });
      assert.equal(confirmed.status, 200);
      assert.deepEqual(await confirmed.json(), { id: 1 });
    }
    assert.deepEqual(books, [{ id: 1, isbn: null }]);
    assert.deepEqual([...library], ['7:1']);

    books[0].isbn = '9782070612758';
    const existingResponse = await upload(photo);
    assert.equal(existingResponse.status, 200);
    const existing = await existingResponse.json();
    assert.deepEqual(existing.existing, books);
    assert.equal((await confirm({ confirmation: existing.confirmation })).status, 409);
    assert.equal((await confirm({ confirmation: existing.confirmation, livre_id: 2 })).status, 409);
    assert.equal((await confirm({ confirmation: existing.confirmation, livre_id: 1 })).status, 200);
    assert.equal(books.length, 1);
    assert.equal(library.size, 1);
    assert.equal((await upload(photo)).status, 429);
  } finally {
    await app.close();
  }
});

await test('PostgreSQL sérialise les confirmations et retrouve les variantes du même livre', {
  skip: !process.env.COVER_TEST_DATABASE_URL,
}, async () => {
  process.env.DATABASE_URL = process.env.COVER_TEST_DATABASE_URL;
  const db = new DatabaseService();
  const cover = new CoverService(db);
  const key = crypto.randomUUID();
  const user = await db.utilisateurs.create({
    data: { email: `${key}@example.test`, pseudo: 'Test couverture', mot_de_passe: 'unused' },
  });
  const session = { userId: user.id, sessionId: key };
  const title = `L’Été de ${key}`;
  try {
    cover.runPython = async () => ({ ...result, title });
    const first = await cover.recognize(photo, session);
    const second = await cover.recognize(photo, session);
    assert.deepEqual(first.existing, []);
    assert.deepEqual(second.existing, []);
    const [a, b] = await Promise.all([
      cover.confirm({ confirmation: first.confirmation }, session),
      cover.confirm({ confirmation: second.confirmation }, session),
    ]);
    assert.deepEqual(a, b);
    assert.equal(await db.livres.count({ where: { titre: title } }), 1);
    assert.equal(await db.bibliotheque.count({ where: { utilisateur_id: user.id } }), 1);

    cover.runPython = async () => ({ title: `L ETE de ${key}`, authors: ['Antoine de Saint Exupery'], verified: true, timings });
    const variant = await cover.recognize(photo, session);
    assert.deepEqual(variant.existing, [{ id: a.id, isbn: null }]);
    assert.deepEqual(await cover.confirm({ confirmation: variant.confirmation, livre_id: a.id }, session), a);
  } finally {
    await db.utilisateurs.delete({ where: { id: user.id } });
    await db.livres.deleteMany({ where: { titre: title } });
    await db.$disconnect();
  }
});
