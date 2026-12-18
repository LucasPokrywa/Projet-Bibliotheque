import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsString, Length, Max, Min, ValidateIf } from 'class-validator';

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
