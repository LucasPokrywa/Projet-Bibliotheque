import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsISBN, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { normalizeIsbn } from './isbn.dto.js';

function trim({ value }: { value: unknown }) {
  return typeof value === 'string' ? value.trim() : value;
}

class TitleDto {
  @ApiProperty({ type: String, example: 'Germinal' })
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  @Matches(/[\p{L}\p{N}]/u)
  title: string;
}

export class SearchDto extends TitleDto {
  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  @Matches(/[\p{L}\p{N}]/u)
  author?: string;

  @ApiPropertyOptional({ type: Number, default: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  page = 1;
}

export class ConfirmEditionDto extends TitleDto {
  @ApiProperty({ type: String })
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  @Matches(/\S/)
  author: string;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @Transform(normalizeIsbn)
  @IsISBN('13')
  isbn?: string;

  @ApiPropertyOptional({ type: String, description: 'AAAA, AAAA-MM ou AAAA-MM-JJ' })
  @IsOptional()
  @Matches(/^(?!0000)\d{4}(?:-(?:0[1-9]|1[0-2])(?:-\d{2})?)?$/)
  @IsDateString({ strict: true })
  publishedDate?: string;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  publisher?: string;

  @ApiPropertyOptional({ type: Boolean, description: 'Accepter une fiche sans ISBN aux mêmes métadonnées' })
  @IsOptional()
  @IsBoolean()
  reuse?: boolean;
}

export class EditionDto {
  @ApiProperty({ type: String }) title: string;
  @ApiProperty({ type: String }) subtitle: string;
  @ApiProperty({ type: [String] }) authors: string[];
  @ApiProperty({ type: String }) publisher: string;
  @ApiProperty({ type: String }) publishedDate: string;
  @ApiProperty({ type: String }) language: string;
  @ApiPropertyOptional({ type: String }) thumbnail?: string;
  @ApiPropertyOptional({ type: String }) isbn10?: string;
  @ApiPropertyOptional({ type: String }) isbn13?: string;
}

export class SearchResultDto {
  @ApiProperty({ type: [EditionDto] }) items: EditionDto[];
  @ApiProperty({ type: Boolean }) more: boolean;
}
