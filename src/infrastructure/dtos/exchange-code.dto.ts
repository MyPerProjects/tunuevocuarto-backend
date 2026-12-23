import { IsString, Length, Matches } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class ExchangeCodeDto {
  @ApiProperty({
    description: 'Código temporal de un solo uso recibido tras Google OAuth',
  })
  @IsString()
  @Length(64, 64, { message: 'Código de autenticación inválido' })
  @Matches(/^[a-f0-9]+$/, { message: 'Formato de código inválido' })
  code!: string;
}
