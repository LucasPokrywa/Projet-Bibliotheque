import { ConflictException, HttpException, Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { DatabaseService } from '../database.service.js';
import { BibliothequeService } from '../bibliotheque/bibliotheque.service.js';
import { normalizeIsbn } from './dto/isbn.dto.js';
import { IsbnService } from './isbn.service.js';
import type { ConfirmEditionDto, SearchDto, EditionDto } from './dto/external.dto.js';

const execute = promisify(execFile);
const script = fileURLToPath(new URL('../../python_script/title_search.py', import.meta.url));

type RankedBook = EditionDto & { rank: number };
type Block = { items: RankedBook[]; more: boolean; alternative?: boolean };

const maxResults = 400;
const maxBlocks = 12;

class SearchCache {
  expires = Date.now() + 300000;
  items: RankedBook[] = [];
  seen = new Set<string>();
  offset = 0;
  alternative = false;
  more = true;
  pending?: Promise<void>;
}

@Injectable()
export class ExternalService {
  private cache = new Map<string, SearchCache>();
  private running = 0;

  constructor(
    @Inject(DatabaseService) private db: DatabaseService,
    @Inject(BibliothequeService) private library: BibliothequeService,
    @Inject(IsbnService) private isbn: IsbnService,
  ) {}

  async search({ title, author = '', page = 1 }: SearchDto) {
    const start = (page - 1) * 10;
    const terms = [title.toLowerCase(), author?.toLowerCase() ?? ''];
    const key = JSON.stringify(terms);
    let entry = this.cache.get(key);
    if (!entry || entry.expires <= Date.now()) {
      if (this.cache.size >= 100) this.cache.delete(this.cache.keys().next().value!);
      entry = new SearchCache();
      this.cache.set(key, entry);
    }
    while (entry.more && entry.items.length <= start + 10) {
      entry.pending ??= this.extend(entry, terms);
      await entry.pending;
    }
    const end = start + 10;
    const items = entry.items.slice(start, end).map(({ rank, ...book }) => book);
    return { items, more: entry.more || entry.items.length > end };
  }

  private async extend(entry: SearchCache, terms: string[]) {
    try {
      const block = await this.fetchBooks(JSON.stringify([...terms, entry.offset, entry.alternative]));
      // Seules les pages complètes ayant déjà un résultat suivant sont stables.
      // Reproduire le même classement quel que soit l’ordre des pages demandées.
      const frozen = Math.max(0, Math.floor((entry.items.length - 1) / 10) * 10);
      const tail = entry.items.slice(frozen);
      for (const book of block.items) {
        const isbn = book.isbn13 || book.isbn10;
        const id = isbn ? String(normalizeIsbn({ value: isbn })) : JSON.stringify([
          book.title, book.subtitle, book.authors, book.publisher, book.publishedDate, book.language,
        ]).toLowerCase();
        if (entry.seen.has(id)) continue;
        entry.seen.add(id);
        tail.push(book);
      }
      entry.items = entry.items.slice(0, frozen).concat(tail.sort((a, b) => a.rank - b.rank)).slice(0, maxResults);
      entry.offset += 40;
      entry.more = block.more && entry.offset < maxBlocks * 40 && entry.items.length < maxResults;
      entry.alternative = block.alternative === true;
    } finally {
      entry.pending = undefined;
    }
  }

  private async fetchBooks(key: string): Promise<Block> {
    if (this.running >= 4) throw new ServiceUnavailableException('Trop de recherches en cours');
    this.running++;
    try {
      const { stdout } = await execute(process.env.PYTHON_BIN || 'python3', [script, key], {
        timeout: 13000, killSignal: 'SIGKILL', encoding: 'utf8',
        env: { PATH: process.env.PATH, GOOGLE_BOOKS_API_KEY: process.env.GOOGLE_BOOKS_API_KEY },
      });
      const result = JSON.parse(stdout) as Block & { error?: number };
      if (result.error === 429) throw new HttpException('Quota Google Books atteint. Réessayez plus tard.', 429);
      if (!Array.isArray(result.items) || result.items.length > 40) throw new Error();
      return result;
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Google Books indisponible. Réessayez plus tard.');
    } finally {
      this.running--;
    }
  }

  confirm(userId: number, dto: ConfirmEditionDto) {
    return this.db.$transaction(async tx => {
      const { title, author, isbn, publishedDate, publisher } = dto;
      const identity = isbn ?? [title, author].map(value => value.trim().replace(/\s+/g, ' ')).join('|');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(normaliser_titre(${identity}), 0))`;
      const date = publishedDate?.length === 10 ? new Date(publishedDate) : null;
      const partial = date ? null : publishedDate || null;
      let existing: { id: number } | undefined;
      if (isbn) {
        existing = await this.isbn.findStored(isbn, tx) ?? undefined;
      } else {
        const matches = await tx.$queryRaw<{ id: number }[]>`
          SELECT id FROM livres WHERE isbn IS NULL
          AND normaliser_titre(titre) = normaliser_titre(${title})
          AND normaliser_titre(auteur) = normaliser_titre(${author})
          AND date_publication IS NOT DISTINCT FROM ${date}::date
          AND date_partielle IS NOT DISTINCT FROM ${partial}::text
          AND normaliser_titre(editeur) IS NOT DISTINCT FROM normaliser_titre(${publisher || null}::text)
          LIMIT 2`;
        if (matches.length > 1 || (matches.length && !dto.reuse)) {
          throw new ConflictException('Édition existante. Précisez la date ou l’éditeur, ou confirmez une fiche unique.');
        }
        existing = matches[0];
      }
      const book = existing ?? await tx.livres.create({
        data: {
          titre: title, auteur: author, isbn: isbn ?? null, editeur: publisher || null,
          date_publication: date, date_partielle: partial,
        },
      });
      await this.library.add(userId, book.id, tx);
      return { id: book.id };
    });
  }
}
