import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Min } from 'class-validator';

export class AddLivreDto {
  @IsInt()
  @Min(1)
  @ApiProperty({ type: Number, example: 1, minimum: 1 })
  livre_id: number;
}
