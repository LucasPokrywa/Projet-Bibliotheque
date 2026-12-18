import { ApiProperty } from '@nestjs/swagger';
import { IsbnResultDto } from './isbn-result.dto.js';

export class IsbnScanResultDto extends IsbnResultDto {
  @ApiProperty({ type: Number, example: 1, description: 'Identifiant du livre enregistré, à transmettre comme livre_id pour l’ajout à la bibliothèque.' })
  id: number;
}
