import { BadRequestException, Inject, Injectable, StreamableFile } from '@nestjs/common';
import { DatabaseService } from './database.service.js';
import { csv } from './csv.js';

const metadata = { titre: true, auteur: true, isbn: true, date_publication: true } as const;
const books = { id: true, ...metadata } as const;
const entries = { id: true, utilisateur_id: true, livre_id: true, lu: true } as const;
const users = { id: true, pseudo: true, email: true, permission: true, date_inscription: true } as const;
const orderBy = { id: 'asc' } as const;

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
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  async personal(userId: number, format: string) {
    this.validate(format);
    const rows = await this.db.bibliotheque.findMany({
      where: { utilisateur_id: userId }, orderBy,
      select: { ...entries, livre: { select: metadata } },
    });
    return file('ma_bibliotheque', format, { ...entries, ...metadata },
      rows.map(({ livre, ...entry }) => ({ ...entry, ...livre })));
  }

  async table(table: string, format: string) {
    this.validate(format);
    switch (table) {
      case 'livres':
        return file(table, format, books, await this.db.livres.findMany({ select: books, orderBy }));
      case 'bibliotheque':
        return file(table, format, entries, await this.db.bibliotheque.findMany({ select: entries, orderBy }));
      case 'utilisateurs':
        return file(table, format, users, await this.db.utilisateurs.findMany({ select: users, orderBy }));
      default:
        throw new BadRequestException('Table non autorisée');
    }
  }

  private validate(format: string) {
    if (format !== 'json' && format !== 'csv') throw new BadRequestException('Format attendu : json ou csv');
  }
}
