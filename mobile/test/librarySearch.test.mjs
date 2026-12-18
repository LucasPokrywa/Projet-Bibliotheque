import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterLibrary } from '../librarySearch.ts';

test('ordre du serveur, compléments auteur et ISBN, puis effacement', () => {
  const books = [
    { livre_id: 1, auteur: 'Émile Zola', isbn: '123' },
    { livre_id: 2, auteur: 'Émile', isbn: null },
    { livre_id: 3, auteur: 'Autre', isbn: null },
  ];
  assert.deepEqual(filterLibrary(books, 'emile', [3, 2]), [books[2], books[1], books[0]]);
  assert.deepEqual(filterLibrary(books, '123', []), [books[0]]);
  assert.deepEqual(filterLibrary(books, 'absent', []), []);
  assert.equal(filterLibrary(books, '', [2]), books);
});
