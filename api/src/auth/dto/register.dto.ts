import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length, Matches } from 'class-validator';
import { LoginDto } from './login.dto.js';

export class RegisterDto extends LoginDto {
  @IsString()
  @Length(1, 100)
  @Matches(/\S/)
  @ApiProperty({ type: String, example: 'Lucas', minLength: 1, maxLength: 100 })
  pseudo: string;
}
