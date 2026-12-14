import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsISBN, IsString, MaxLength, isISBN } from 'class-validator';

export class IsbnDto {
  @ApiProperty({
    type: String,
    example: '9782070612758',
    description: 'ISBN-13 valide ou ISBN-10 valide converti en ISBN-13. Espaces et tirets acceptés.',
  })
  @Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;

    const isbn = value.replace(/[\s-]/g, '').toUpperCase();
    if (!isISBN(isbn, '10')) return isbn;

    const prefix = `978${isbn.slice(0, 9)}`;
    const sum = Array.from(prefix).reduce(
      (total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3),
      0,
    );
    return `${prefix}${(10 - (sum % 10)) % 10}`;
  })
  @IsString()
  @MaxLength(13)
  @IsISBN('13', { message: 'isbn doit être un ISBN-13 ou un ISBN-10 valide' })
  isbn: string;
}

export class IsbnResultDto {
  @ApiProperty({ type: String, nullable: true, example: 'Le Petit Prince' })
  title: string | null;

  @ApiProperty({ type: [String], example: ['Antoine de Saint-Exupéry'] })
  authors: string[];
}

export class IsbnScanResultDto extends IsbnResultDto {
  @ApiProperty({ type: Number, example: 1, description: 'Identifiant du livre enregistré, à transmettre comme livre_id pour l’ajout à la bibliothèque.' })
  id: number;
}
