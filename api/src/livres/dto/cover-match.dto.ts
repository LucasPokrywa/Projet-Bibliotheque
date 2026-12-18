import { ApiProperty } from '@nestjs/swagger';

export class CoverMatchDto {
  @ApiProperty({ type: Number })
  id: number;

  @ApiProperty({ type: String, nullable: true })
  isbn: string | null;
}
