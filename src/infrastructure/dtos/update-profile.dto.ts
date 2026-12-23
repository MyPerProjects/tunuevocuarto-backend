import { IsOptional, IsString, Matches } from 'class-validator';

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @Matches(/^9\d{8}$/, {
    message: 'El número de Yape debe empezar con 9 y tener 9 dígitos',
  })
  yapeNumber?: string;

  @IsOptional()
  @IsString()
  @Matches(/^$|^\d{14}$/, {
    message: 'La cuenta BCP debe tener exactamente 14 dígitos o quedar vacía',
  })
  bcpAccount?: string;
}
