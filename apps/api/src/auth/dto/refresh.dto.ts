import { IsString, Length, ValidateIf } from 'class-validator';
import { RefreshTokenDeliveryDto } from './refresh-token-delivery.dto';

export class RefreshDto extends RefreshTokenDeliveryDto {
  /** Required unless refreshTokenDelivery is cookie, and refused with it. */
  @ValidateIf(
    (dto: RefreshDto) =>
      dto.refreshTokenDelivery !== 'cookie' || dto.refreshToken !== undefined,
  )
  @IsString()
  @Length(43, 43)
  refreshToken?: string;
}
