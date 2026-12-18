import { ApiProperty } from '@nestjs/swagger';

export class UserResponseDto {
  @ApiProperty({ type: Number, enum: [0, 1], example: 0, description: '0 : utilisateur normal ; 1 : administrateur.' })
  permission: 0 | 1;
  @ApiProperty({ type: Number, example: 1 })
  id: number;
  @ApiProperty({ type: String, example: 'Lucas' })
  pseudo: string;
  @ApiProperty({ type: String, format: 'email', example: 'lucas@example.com' })
  email: string;
  @ApiProperty({ type: String, format: 'date-time' })
  date_inscription: string;
}
