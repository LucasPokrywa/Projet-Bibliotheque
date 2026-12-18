import { ApiProperty } from '@nestjs/swagger';
import { CoverResultDto } from './cover-result.dto.js';

export class CoverTextResultDto {
  @ApiProperty({ type: CoverResultDto, nullable: true })
  match: CoverResultDto | null;
}
