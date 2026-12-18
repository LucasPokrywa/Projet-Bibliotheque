import { ExternalService } from '../dist/livres/external.service.js';
import { searchQuery } from '../dist/bibliotheque/search.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../dist/app.module.js';
import { DatabaseService } from '../dist/database.service.js';
import { IsbnService } from '../dist/livres/isbn.service.js';
import { CoverService } from '../dist/livres/cover.service.js';

test('API v1 avec PostgreSQL éphémère', async t => {
  assert.equal(process.env.BIBLIO_TEST_DB, '1');
  assert.equal(process.env.PGDATABASE, 'biblio_e2e');
  assert.equal(process.env.PGHOST, '127.0.0.1');
  assert.ok(!process.env.DATABASE_URL);
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  t.after(() => app.close());
  const db = app.get(DatabaseService);
  const isbn = '9782070612758';
  const metadata = { title: 'Roman E2E', authors: ['Auteur'] };
  let lookups = 0;
  app.get(IsbnService).lookupWithPython = async code => {
    assert.equal(code, isbn);
    lookups++;
    return metadata;
  };
  app.get(CoverService).runPython = async (_, mode) => ({
    title: 'Le Petit Prince', authors: ['Antoine de Saint-Exupéry'],
    verified: mode === 'text',
    timings: { imageToTextMs: mode === 'text' ? null : 100, googleBooksMs: 120 },
  });
  const passed = new Set();
  app.use((req, res, next) => {
    res.on('finish', () => {
      if (res.statusCode < 300 && req.route) passed.add(req.method + ' ' + req.route.path);
    });
    next();
  });
  await app.listen(0, '127.0.0.1');
  const base = await app.getUrl() + '/v1';
  async function call(method, path, status, cookie, data) {
    const headers = cookie ? { Cookie: cookie } : {};
    let body = data;
    if (data !== undefined && !(data instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(data);
    }
    const r = await fetch(base + path, { method, headers, body });
    assert.equal(r.status, status, method + ' ' + path + ' → ' + r.status);
    const raw = await r.text();
    return {
      data: raw && r.headers.get('content-type')?.includes('application/json') ? JSON.parse(raw) : raw,
      cookie: r.headers.getSetCookie()[0]?.split(';')[0],
    };
  }
  const get = (path, cookie, status = 200) => call('GET', path, status, cookie);
  const post = (path, cookie, data, status = 200) => call('POST', path, status, cookie, data);
  assert.equal((await get('')).data, 'Hello World!');
  assert.deepEqual((await get('/health')).data, { status: 'ok', database: 'up' });
  await get('/users/me', null, 401);
  async function account(pseudo) {
    const credentials = { email: pseudo + '@example.com', mot_de_passe: 'mot-de-passe-de-test-2026' };
    const user = (await post('/auth/register', null, { pseudo, ...credentials }, 201)).data;
    assert.equal(user.permission, 0);
    assert.ok(!('mot_de_passe' in user));
    const cookie = (await post('/auth/login', null, credentials)).cookie;
    assert.match(cookie, /^bibliotheque_session=.+/);
    const me = (await get('/users/me', cookie)).data;
    assert.equal(me.email, credentials.email.toLowerCase());
    return { cookie, id: me.id };
  }
  const { cookie: a, id } = await account('Alice');
  const { cookie: b } = await account('Benoit');
  const book = (await post('/livres/isbn', a, { isbn })).data;
  assert.ok(book.id);
  assert.equal((await post('/livres/isbn', a, { isbn })).data.id, book.id);
  assert.deepEqual((await get('/livres/isbn/' + isbn, a)).data, metadata);
  assert.equal(lookups, 1);
  assert.equal((await get('/livres/' + book.id, a)).data.id, book.id);
  assert.ok((await get('/livres', a)).data.some(row => row.id === book.id));
  const lib = '/bibliotheque';
  const entry = lib + '/' + book.id;
  await post(lib, a, { livre_id: book.id }, 201);
  await post(lib, a, { livre_id: book.id }, 409);
  assert.deepEqual((await get(lib, b)).data, []);
  await call('PATCH', entry, 404, b, { lu: true });
  await call('DELETE', entry, 404, b);
  assert.equal((await call('PATCH', entry, 200, a, { lu: true })).data.lu, true);
  const personal = lib + '/export?format=json';
  const admin = '/admin/export/utilisateurs?format=csv';
  await get(admin, a, 403);
  await get(personal, null, 401);
  await get(lib + '/export?format=xml', a, 400);
  const rows = (await get(personal, a)).data;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].utilisateur_id, id);
  assert.equal(rows[0].lu, true);
  await get(personal, a, 429);
  await db.utilisateurs.update({ where: { id }, data: { permission: 1 } });
  await get(admin, a, 429);
  assert.deepEqual((await get(lib, b)).data, []);
  await call('DELETE', entry, 204, a);
  const { cookie: c, id: adminId } = await account('Charles');
  await db.utilisateurs.update({ where: { id: adminId }, data: { permission: 1 } });
  await get('/admin/export/sessions?format=json', c, 400);
  const csv = (await get(admin, c)).data;
  assert.match(csv, /Alice/);
  assert.doesNotMatch(csv, /mot_de_passe|scrypt/i);
  const cover = '/livres/cover';
  const form = new FormData();
  form.append('image', new Blob([Buffer.from('ffd8ffe0', 'hex')], { type: 'image/jpeg' }), 'cover.jpg');
  const { confirmation } = (await post(cover, b, form)).data;
  assert.ok(confirmation);
  const text = { text: 'Le Petit Prince\nAntoine de Saint-Exupéry', query: 'Le Petit Prince' };
  const { match } = (await post(cover + '/text', b, text)).data;
  assert.equal(match.verified, true);
  assert.deepEqual((await get(lib, b)).data, []);
  await post(cover + '/confirm', a, { confirmation }, 400);
  const confirmed = (await post(cover + '/confirm', b, { confirmation })).data;
  assert.ok(confirmed.id);
  assert.equal((await get(lib, b)).data.length, 1);
  const search = async (q, cookie = a, status = 200) =>
    (await get('/bibliotheque/search?' + new URLSearchParams({ q }), cookie, status)).data;
  await search('ventre', null, 401);
  await search('x'.repeat(256), a, 400);
  await search('\0', a, 400);
  await get('/bibliotheque/search', a, 400);
  const title = 'Le Ventre de Paris';
  async function shelve(titre) {
    const livre = await db.livres.create({ data: { titre, auteur: 'Émile Zola' } });
    await db.bibliotheque.create({ data: { utilisateur_id: id, livre_id: livre.id } });
  }
  await shelve(title);
  for (const q of [title, title.toLowerCase(), title.toUpperCase(), 'ventre', 'ventr',
    'Le Vantre de Pariz', 'Ventre de Pari', '  Lé   VÊNTRE de  Paris ', 'ventree']) {
    assert.deepEqual((await search(q)).map(row => row.titre), [title], q);
  }
  for (const q of ['', '   ', 'Germinal', '%', '_', "' OR 1=1 --", 'x'.repeat(255)]) {
    assert.deepEqual(await search(q), [], q);
  }
  assert.deepEqual(await search('ventre', b), []);
  for (const titre of ['Vantre', 'Ventre plat', 'Ventre', 'Ventrerait', 'Été 100%']) await shelve(titre);
  assert.deepEqual((await search('ete')).map(row => row.titre), ['Été 100%']);
  assert.deepEqual((await search('%')).map(row => row.titre), ['Été 100%']);
  assert.deepEqual((await search('ventre')).map(row => row.titre),
    ['Ventre', 'Ventrerait', 'Ventre plat', title, 'Vantre']);
  for (let n = 0; n < 23; n++) await shelve('Collection ' + n);
  const ids = (await search('collection')).map(row => row.livre_id);
  assert.equal(ids.length, 20);
  assert.equal(new Set(ids).size, 20);
  assert.deepEqual((await search('collection')).map(row => row.livre_id), ids);
  const plan = await db.$queryRaw`EXPLAIN (ANALYZE, BUFFERS) ${searchQuery(id, 'collectoin')}`;
  t.diagnostic(plan.map(row => row['QUERY PLAN']).join('\n'));
  const external = '/livres/search/external';
  const confirm = external + '/confirm';
  const edition = { title: 'Germinal', author: 'Zola', publishedDate: '1885-03', publisher: 'A' };
  app.get(ExternalService).fetchBooks = async () => ({
    items: [{ title: edition.title, authors: [edition.author], rank: 0 }], more: false,
  });
  assert.equal((await get(external + '?title=Germnal', a)).data.items[0].title, edition.title);
  await post(confirm, null, edition, 401);
  const added = await Promise.all([a, b].map(cookie =>
    post(confirm, cookie, { ...edition, reuse: true }, 201)));
  const shared = added[0].data.id;
  assert.equal(added[1].data.id, shared);
  assert.ok((await search('Germinal', a)).some(row => row.livre_id === shared));
  const stored = await db.livres.findUniqueOrThrow({ where: { id: shared } });
  assert.equal(stored.date_partielle, '1885-03');
  assert.equal(stored.date_publication, null);
  await post(confirm, a, edition, 409);
  const other = await post(confirm, a, { ...edition, publisher: 'B' }, 201);
  assert.notEqual(other.data.id, shared);
  await post('/auth/logout', a, undefined, 204);
  await get('/users/me', a, 401);
  await post('/auth/logout-all', b, undefined, 204);
  await get('/users/me', b, 401);
  // Express 5 : comparer les routes réellement montées aux succès HTTP.
  const stack = app.getHttpAdapter().getInstance().router.stack;
  const routes = stack.filter(l => l.route).flatMap(({ route }) =>
    Object.keys(route.methods).map(m => m.toUpperCase() + ' ' + route.path));
  assert.ok(routes.length >= 20);
  assert.deepEqual(routes.filter(route => !passed.has(route)), []);
  t.diagnostic(passed.size + ' routes exercées avec succès');
});
