import { IsEmail, IsString, Length, Matches, MaxLength } from 'class-validator';
import { IsNotReservedUsername } from '../../common/reserved-names';
import { RefreshTokenDeliveryDto } from './refresh-token-delivery.dto';

export class RegisterDto extends RefreshTokenDeliveryDto {
  @IsString()
  @Length(3, 50)
  @Matches(/^[a-zA-Z0-9_]+$/)
  @IsNotReservedUsername()
  username!: string;

  @IsEmail()
  @MaxLength(255)
  email!: string;

  @IsString()
  @Length(12, 128)
  password!: string;
}
