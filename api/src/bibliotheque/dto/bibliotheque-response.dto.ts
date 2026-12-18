import { ApiProperty } from '@nestjs/swagger';

export class BibliothequeResponseDto {
  @ApiProperty({
    type: Number,
    example: 1,
    description: 'Identifiant de l’entrée dans la bibliothèque.',
  })
  id: number;
  @ApiProperty({ type: Number, example: 1 })
  livre_id: number;
  @ApiProperty({ type: Boolean, example: false })
  lu: boolean;
}
