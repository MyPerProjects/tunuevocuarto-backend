import { ApiProperty } from '@nestjs/swagger';
import {
  IsNumber,
  IsPositive,
  IsInt,
  IsDateString,
  IsIn,
} from 'class-validator';

export class CreateLeaseDto {
  @ApiProperty({ example: 1 })
  @IsInt()
  @IsPositive()
  tenantId!: number;

  @ApiProperty({ example: 5 })
  @IsInt()
  @IsPositive()
  unitId!: number;

  @ApiProperty({ example: '2026-05-10' })
  @IsDateString(
    {},
    { message: 'La fecha de inicio debe tener un formato válido (YYYY-MM-DD)' },
  )
  startDate!: Date;

  @ApiProperty({ example: 550.0 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive({ message: 'El precio de renta debe ser un número mayor a cero' })
  monthlyRent!: number;
}

export class UpdatePaymentStatusDto {
  @ApiProperty({ enum: ['al_dia', 'pendiente'], example: 'pendiente' })
  @IsIn(['al_dia', 'pendiente'], {
    message: 'El estado de pago debe ser "al_dia" o "pendiente"',
  })
  status!: 'al_dia' | 'pendiente';
}
