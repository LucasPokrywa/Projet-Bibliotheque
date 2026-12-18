import { ApiProperty } from '@nestjs/swagger';
import { CoverMatchDto } from './cover-match.dto.js';
import { CoverTimingsDto } from './cover-timings.dto.js';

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
