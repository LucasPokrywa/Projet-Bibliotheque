import { BadRequestException, HttpException, HttpStatus, Inject, Injectable, StreamableFile } from '@nestjs/common';
import { DatabaseService } from './database.service.js';
import { csv } from './csv.js';

const metadata = { titre: true, auteur: true, isbn: true, date_publication: true } as const;
const books = { id: true, ...metadata } as const;
const entries = { id: true, utilisateur_id: true, livre_id: true, lu: true } as const;
const users = { id: true, pseudo: true, email: true, permission: true, date_inscription: true } as const;
const orderBy = { id: 'asc' } as const;
const exportIntervalMs = 60 * 60 * 1000;

export class ExportLimitException extends HttpException {
  constructor(readonly retryAfter: number) {
    super('Un seul export par heure est autorisé pour ce compte.', HttpStatus.TOO_MANY_REQUESTS);
  }
}

function file(name: string, format: string, fields: object, rows: Record<string, unknown>[]) {
  const json = format === 'json';
  const date = new Date().toISOString().slice(0, 10);
  return new StreamableFile(Buffer.from(json ? JSON.stringify(rows) : csv(Object.keys(fields), rows)), {
    type: (json ? 'application/json' : 'text/csv') + '; charset=utf-8',
    disposition: `attachment; filename="${name}_${date}.${format}"`,
  });
}

@Injectable()
export class ExportService {
  private readonly exportDeadlines = new Map<number, number>();

  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  personal(userId: number, format: string) {
    this.validate(format);
    return this.withQuota(userId, async () => {
      const rows = await this.db.bibliotheque.findMany({
        where: { utilisateur_id: userId }, orderBy,
        select: { ...entries, livre: { select: metadata } },
      });
      return file('ma_bibliotheque', format, { ...entries, ...metadata },
        rows.map(({ livre, ...entry }) => ({ ...entry, ...livre })));
    });
  }

  table(userId: number, table: string, format: string) {
    this.validate(format);
    switch (table) {
      case 'livres':
        return this.withQuota(userId, async () =>
          file(table, format, books, await this.db.livres.findMany({ select: books, orderBy })));
      case 'bibliotheque':
        return this.withQuota(userId, async () =>
          file(table, format, entries, await this.db.bibliotheque.findMany({ select: entries, orderBy })));
      case 'utilisateurs':
        return this.withQuota(userId, async () =>
          file(table, format, users, await this.db.utilisateurs.findMany({ select: users, orderBy })));
      default:
        throw new BadRequestException('Table non autorisée');
    }
  }

  private async withQuota(userId: number, generate: () => Promise<StreamableFile>) {
    const now = performance.now();
    // Les échéances sont insérées dans l’ordre et toutes ont la même durée.
    for (const [id, deadline] of this.exportDeadlines) {
      if (deadline > now) break;
      this.exportDeadlines.delete(id);
    }
    const existingDeadline = this.exportDeadlines.get(userId);
    if (existingDeadline !== undefined) {
      throw new ExportLimitException(Math.ceil((existingDeadline - now) / 1000));
    }

    const deadline = now + exportIntervalMs;
    this.exportDeadlines.set(userId, deadline);
    try {
      return await generate();
    } catch (error) {
      if (this.exportDeadlines.get(userId) === deadline) this.exportDeadlines.delete(userId);
      throw error;
    }
  }

  private validate(format: string) {
    if (format !== 'json' && format !== 'csv') throw new BadRequestException('Format attendu : json ou csv');
  }
}
