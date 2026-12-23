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
  ArrayMinSize,
  ArrayMaxSize,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreateUnitDto {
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

  @IsIn(['vacio', 'mantenimiento'], {
    message: 'El estado inicial debe ser "vacio" o "mantenimiento"',
  })
  status!: string;

  @IsIn(['Cuarto', 'Mini-Depa', 'Departamento'], {
    message: 'Tipo de unidad no válido',
  })
  type!: string;
}

export class CreateFloorDto {
  @IsInt()
  @Min(1, { message: 'El nivel del piso debe ser mayor o igual a 1' })
  @Max(50, { message: 'El nivel del piso excede el máximo permitido' })
  level!: number;

  @IsArray()
  @ArrayMaxSize(100, { message: 'Un piso no puede exceder 100 unidades' })
  @ValidateNested({ each: true })
  @Type(() => CreateUnitDto)
  units!: CreateUnitDto[];
}

export class CreatePropertyDto {
  @IsString()
  @IsNotEmpty({ message: 'El nombre de la propiedad es obligatorio' })
  @MaxLength(120, { message: 'El nombre no puede superar 120 caracteres' })
  name!: string;

  @IsString()
  @IsNotEmpty({ message: 'La dirección de la propiedad es obligatoria' })
  @MaxLength(250, { message: 'La dirección no puede superar 250 caracteres' })
  address!: string;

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
  @ArrayMinSize(1, { message: 'La propiedad debe tener al menos un piso' })
  @ArrayMaxSize(30, { message: 'Una propiedad no puede exceder 30 pisos' })
  @ValidateNested({ each: true })
  @Type(() => CreateFloorDto)
  floors!: CreateFloorDto[];
}
