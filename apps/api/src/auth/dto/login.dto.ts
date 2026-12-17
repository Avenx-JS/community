import { IsString, Length, Validate } from 'class-validator';
import { RefreshTokenDeliveryDto } from './refresh-token-delivery.dto';
import { SafeIdentifierConstraint } from '../../common/safe-text.constraint';

export class LoginDto extends RefreshTokenDeliveryDto {
  /** Username or email address. */
  @IsString()
  @Length(1, 255)
  @Validate(SafeIdentifierConstraint)
  identifier!: string;

  @IsString()
  @Length(12, 128)
  password!: string;
}
