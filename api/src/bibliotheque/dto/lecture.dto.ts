import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

export class LectureDto {
  @IsBoolean()
  @ApiProperty({ type: Boolean, example: true })
  lu: boolean;
}
