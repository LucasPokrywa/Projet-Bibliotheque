import { HttpException, Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { DatabaseService } from '../database.service.js';
import { BibliothequeService } from '../bibliotheque/bibliotheque.service.js';
import { CoverService } from './cover.service.js';
import { IsbnService } from './isbn.service.js';
import type { ConfirmEditionDto, SearchDto, SearchResultDto } from './dto/external.dto.js';

const execute = promisify(execFile);
const script = fileURLToPath(new URL('../../python_script/title_search.py', import.meta.url));

@Injectable()
export class ExternalService {
  private cache = new Map<string, { expires: number; result: Promise<SearchResultDto> }>();
  private running = 0;

  constructor(
    @Inject(DatabaseService) private db: DatabaseService,
    @Inject(BibliothequeService) private library: BibliothequeService,
    @Inject(IsbnService) private isbn: IsbnService,
    @Inject(CoverService) private cover: CoverService,
  ) {}

  async search({ title, author = '', page = 1 }: SearchDto) {
    const start = (page - 1) * 10;
    const index = start % 40;
    const key = JSON.stringify([title.toLowerCase(), author.toLowerCase(), start - index]);
    let entry = this.cache.get(key);
    if (!entry || entry.expires <= Date.now()) {
      if (this.running >= 4) throw new ServiceUnavailableException('Trop de recherches en cours');
      if (this.cache.size >= 100) this.cache.delete(this.cache.keys().next().value!);
      entry = { expires: Date.now() + 300000, result: this.fetchBooks(key) };
      this.cache.set(key, entry);
      entry.result.catch(() => this.cache.delete(key));
    }
    const { items, more } = await entry.result;
    return { items: items.slice(index, index + 10), more: more || items.length > index + 10 };
  }

  private async fetchBooks(key: string): Promise<SearchResultDto> {
    this.running++;
    try {
      const { stdout } = await execute(process.env.PYTHON_BIN || 'python3', [script, key], {
        timeout: 13000, killSignal: 'SIGKILL', encoding: 'utf8',
        env: { PATH: process.env.PATH, GOOGLE_BOOKS_API_KEY: process.env.GOOGLE_BOOKS_API_KEY },
      });
      const result = JSON.parse(stdout) as SearchResultDto & { error?: number };
      if (result.error === 429) throw new HttpException('Quota Google Books atteint. Réessayez plus tard.', 429);
      if (!Array.isArray(result.items)) throw new Error();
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
      await tx.$executeRaw`LOCK TABLE livres IN SHARE ROW EXCLUSIVE MODE`;
      const existing = dto.isbn
        ? await this.isbn.findStored(dto.isbn, tx)
        : (await this.cover.findMatches(tx, { title: dto.title, authors: [dto.author] })).find(match => match.isbn === null);
      const book = existing ?? await tx.livres.create({
        data: {
          titre: dto.title, auteur: dto.author, isbn: dto.isbn ?? null,
          date_publication: dto.publishedDate ? new Date(dto.publishedDate) : null,
        },
      });
      await this.library.add(userId, book.id, tx);
      return { id: book.id };
    });
  }
}
