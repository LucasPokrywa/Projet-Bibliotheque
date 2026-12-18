import type { Book } from './api';

const searchable = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function filterLibrary(books: Book[], term: string, matches: number[] | null): Book[] {
  if (!term) return books;
  const query = searchable(term);
  const byId = new Map(books.map(book => [book.livre_id, book]));
  return [
    ...(matches ?? []).flatMap(id => byId.get(id) ?? []),
    ...books.filter(book => !matches?.includes(book.livre_id) && query &&
      [book.auteur, book.isbn ?? ''].some(value => searchable(value).includes(query))),
  ].slice(0, 20);
}
