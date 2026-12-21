import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, ValidateIf } from 'class-validator';

export const REFRESH_TOKEN_DELIVERIES = ['body', 'cookie'] as const;
export type RefreshTokenDelivery = (typeof REFRESH_TOKEN_DELIVERIES)[number];

// How a client selects the cookie mode. A body field rather than a header,
// because the ValidationPipe refuses a misspelled field or value with 400: a
// header with a typo would be ignored and the token returned in the body.
export class RefreshTokenDeliveryDto {
  @ApiPropertyOptional({
    enum: REFRESH_TOKEN_DELIVERIES,
    default: 'body',
    description:
      'cookie: the refresh token travels only in an HttpOnly cookie and is ' +
      'not in the response body. For browser clients on the same origin as ' +
      'the API; any other request is 403.',
  })
  @ValidateIf(
    (dto: RefreshTokenDeliveryDto) => dto.refreshTokenDelivery !== undefined,
  )
  @IsIn(REFRESH_TOKEN_DELIVERIES)
  refreshTokenDelivery?: RefreshTokenDelivery;
}
