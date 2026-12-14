import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database.service.js';

@Injectable()
export class LivresService {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  list() {
    return this.db.livres.findMany({ orderBy: { id: 'asc' }, take: 100 });
  }

  async findById(id: number) {
    const book = await this.db.livres.findUnique({ where: { id } });
    if (!book) throw new NotFoundException('Livre introuvable');
    return book;
  }
}
