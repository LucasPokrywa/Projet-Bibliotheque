import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, NotContains } from 'class-validator';

export class SearchDto {
  @ApiProperty({ type: String, maxLength: 255, example: 'ventre' })
  @IsString()
  @MaxLength(255)
  @NotContains('\0')
  q: string;
}
