import { ApiProperty } from '@nestjs/swagger';

export class CoverTimingsDto {
  @ApiProperty({ type: Number, nullable: true, description: 'Durée de l’extraction Gemini en millisecondes, ou null si le texte a été lu sur le téléphone.' })
  imageToTextMs: number | null;

  @ApiProperty({ type: Number, nullable: true, description: 'Durée de la vérification en millisecondes, ou null si elle est désactivée.' })
  googleBooksMs: number | null;
}
