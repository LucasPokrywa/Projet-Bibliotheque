import { ApiProperty } from '@nestjs/swagger';

export class SessionResponseDto {
  @ApiProperty({ type: Number, example: 3600 })
  expires_in: number;
}
