import { ApiProperty, IntersectionType, OmitType } from '@nestjs/swagger';
import { LivreResponseDto } from '../../livres/dto/livre-response.dto.js';
import { BibliothequeResponseDto } from './bibliotheque-response.dto.js';

export class BibliothequeLivreResponseDto extends IntersectionType(
  LivreResponseDto,
  OmitType(BibliothequeResponseDto, ['id'] as const),
) {
  @ApiProperty({
    type: Number,
    example: 1,
    description:
      'Identifiant de l’entrée dans la bibliothèque, et non du livre.',
  })
  declare id: number;
}
