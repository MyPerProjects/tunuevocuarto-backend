import {
  IsString,
  IsNotEmpty,
  IsArray,
  IsNumber,
  IsInt,
  IsPositive,
  Min,
  Max,
  MaxLength,
  Matches,
  IsIn,
  IsOptional,
  ArrayMaxSize,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class UpdateUnitDto {
  @IsOptional()
  @IsInt()
  @IsPositive()
  id?: number;

  @IsString()
  @IsNotEmpty({ message: 'El número de unidad es obligatorio' })
  @MaxLength(30, {
    message: 'El código de unidad no puede superar 30 caracteres',
  })
  unitNumber!: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive({ message: 'El precio debe ser mayor a cero' })
  @Max(1000000, { message: 'El precio excede el máximo permitido' })
  price!: number;

  @IsIn(['vacio', 'ocupado', 'mantenimiento'], {
    message: 'El estado debe ser "vacio", "ocupado" o "mantenimiento"',
  })
  status!: string;

  @IsIn(['Cuarto', 'Mini-Depa', 'Departamento'], {
    message: 'Tipo de unidad no válido',
  })
  type!: string;
}

export class UpdateFloorDto {
  @IsOptional()
  @IsInt()
  @IsPositive()
  id?: number;

  @IsInt()
  @Min(1, { message: 'El nivel del piso debe ser mayor o igual a 1' })
  @Max(50, { message: 'El nivel del piso excede el máximo permitido' })
  level!: number;

  @IsArray()
  @ArrayMaxSize(100, { message: 'Un piso no puede exceder 100 unidades' })
  @ValidateNested({ each: true })
  @Type(() => UpdateUnitDto)
  units: UpdateUnitDto[] = [];
}

export class UpdatePropertyDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'El nombre no puede quedar vacío' })
  @MaxLength(120, { message: 'El nombre no puede superar 120 caracteres' })
  name?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'La dirección no puede quedar vacía' })
  @MaxLength(250, { message: 'La dirección no puede superar 250 caracteres' })
  address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500, {
    message: 'La URL de imagen no puede superar 500 caracteres',
  })
  @Matches(/^$|^https?:\/\/.+/i, {
    message: 'La URL de imagen debe iniciar con http:// o https://',
  })
  imageUrl?: string;

  @IsArray()
  @ArrayMaxSize(30, { message: 'Una propiedad no puede exceder 30 pisos' })
  @ValidateNested({ each: true })
  @Type(() => UpdateFloorDto)
  floors: UpdateFloorDto[] = [];
}
