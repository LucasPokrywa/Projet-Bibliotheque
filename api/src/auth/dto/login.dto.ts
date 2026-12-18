import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, Length, MaxLength } from 'class-validator';

export class LoginDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(255)
  @ApiProperty({
    type: String,
    format: 'email',
    example: 'lucas@example.com',
    maxLength: 255,
  })
  email: string;

  @IsString()
  @Length(12, 128)
  @ApiProperty({
    type: String,
    format: 'password',
    minLength: 12,
    maxLength: 128,
    writeOnly: true,
    example: 'une-phrase-secrete-longue',
  })
  mot_de_passe: string;
}
