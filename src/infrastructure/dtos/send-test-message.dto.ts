import { IsOptional, IsString, Matches } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class SendTestMessageDto {
  @ApiPropertyOptional({
    example: '+51987654321',
    description:
      'Número destino opcional; si se omite se envía al propio número vinculado',
  })
  @IsOptional()
  @IsString()
  @Matches(/^$|^\+?[0-9]{9,15}$/, {
    message: 'El número de teléfono debe tener entre 9 y 15 dígitos',
  })
  phoneNumber?: string;
}
