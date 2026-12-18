import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length } from 'class-validator';

export class CoverTextDto {
  @ApiProperty({ type: String, description: 'Texte lu sur la couverture.' })
  @IsString()
  @Length(1, 2000)
  text: string;

  @ApiProperty({ type: String, description: 'Texte le plus visible de la couverture, utilisé pour la recherche.' })
  @IsString()
  @Length(1, 300)
  query: string;
}
