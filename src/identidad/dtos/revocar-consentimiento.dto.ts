import { IsOptional, IsString, MaxLength } from 'class-validator';

export class RevocarConsentimientoDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  motivo?: string;
}
