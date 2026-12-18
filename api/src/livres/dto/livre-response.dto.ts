import { ApiProperty } from '@nestjs/swagger';

export class LivreResponseDto {
  @ApiProperty({ type: Number, example: 1 })
  id: number;
  @ApiProperty({ type: String, example: 'Le Petit Prince' })
  titre: string;
  @ApiProperty({ type: String, example: 'Antoine de Saint-Exupéry' })
  auteur: string;
  @ApiProperty({ type: String, nullable: true, example: '9782070612758' })
  isbn: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  date_publication: string | null;
  @ApiProperty({ type: String, nullable: true })
  editeur: string | null;
  @ApiProperty({ type: String, nullable: true })
  date_partielle: string | null;
}
