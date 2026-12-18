import { ApiProperty } from '@nestjs/swagger';

export class IsbnResultDto {
  @ApiProperty({ type: String, nullable: true, example: 'Le Petit Prince' })
  title: string | null;

  @ApiProperty({ type: [String], example: ['Antoine de Saint-Exupéry'] })
  authors: string[];
}
