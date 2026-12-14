import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsString, Length, Max, Min, ValidateIf } from 'class-validator';

export class CoverMatchDto {
  @ApiProperty({ type: Number })
  id: number;

  @ApiProperty({ type: String, nullable: true })
  isbn: string | null;
}

export class CoverTimingsDto {
  @ApiProperty({ type: Number, nullable: true, description: 'Durée de l’extraction Gemini en millisecondes, ou null si le texte a été lu sur le téléphone.' })
  imageToTextMs: number | null;

  @ApiProperty({ type: Number, nullable: true, description: 'Durée de la vérification en millisecondes, ou null si elle est désactivée.' })
  googleBooksMs: number | null;
}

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

export class CoverResultDto {
  @ApiProperty({ type: String })
  title: string;

  @ApiProperty({ type: [String] })
  authors: string[];

  @ApiProperty({
    type: Boolean,
    description: 'Titre et auteurs corroborés par Google Books.',
  })
  verified: boolean;

  @ApiProperty({ type: CoverTimingsDto })
  timings: CoverTimingsDto;

  @ApiProperty({ type: [CoverMatchDto] })
  existing: CoverMatchDto[];

  @ApiProperty({ type: String })
  confirmation: string;
}

export class CoverTextResultDto {
  @ApiProperty({ type: CoverResultDto, nullable: true })
  match: CoverResultDto | null;
}

export class ConfirmCoverDto {
  @ApiProperty({ type: String })
  @IsString()
  @Length(1, 4096)
  confirmation: string;

  @ApiPropertyOptional({
    type: Number,
    description: 'Fiche existante choisie par l’utilisateur.',
  })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  livre_id?: number;
}
