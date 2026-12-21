import {
  Body,
  Controller,
  HttpCode,
  HttpException,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ApiAuthenticated, ApiErrorResponses } from '../common/openapi';
import { AppAuthorizationService } from './app-authorization.service';
import { AuthGuard } from './auth.guard';
import type { AuthenticatedRequest } from './auth.guard';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { AuthTokensResponse } from './auth.responses';
import { clientOrigin } from './client-origin';
import {
  AppTokenDto,
  CreateAppAuthorizationDto,
} from './dto/app-authorization.dto';

export class AppAuthorizationResponse {
  @ApiProperty({ description: 'Single-use sign-in code, valid for 5 minutes.' })
  code!: string;

  @ApiProperty({ description: 'Where the web page sends the browser next.' })
  redirect_uri!: string;

  @ApiProperty({ example: 300 })
  expires_in!: number;
}

@ApiTags('auth')
@Controller('auth')
export class AppAuthorizationController {
  constructor(
    private readonly appAuthorization: AppAuthorizationService,
    private readonly authRateLimitService: AuthRateLimitService,
  ) {}

  @Post('app-authorizations')
  @UseGuards(AuthGuard)
  @ApiOperation({
    summary: 'Authorize a native app',
    description:
      'Called by the web app once the signed-in user approves a native app ' +
      '(the Avenx VS Code extension). Returns a single-use code bound to the ' +
      'client, its registered redirect_uri and the PKCE S256 challenge. The ' +
      'web page then sends the browser to redirect_uri with code and state. ' +
      'Rate limited per account.',
  })
  @ApiAuthenticated()
  @ApiCreatedResponse({ type: AppAuthorizationResponse })
  @ApiErrorResponses({
    400: 'Unknown client_id, unregistered redirect_uri or invalid challenge.',
  })
  async authorize(
    @Body() body: CreateAppAuthorizationDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AppAuthorizationResponse> {
    await this.enforceRateLimit(
      response,
      this.authRateLimitService.enforceAppAuthorize(request.user.id),
    );
    return this.appAuthorization.authorize(request.user.id, {
      clientId: body.client_id,
      redirectUri: body.redirect_uri,
      codeChallenge: body.code_challenge,
    });
  }

  @Post('app-token')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Exchange an app sign-in code for tokens',
    description:
      'Called by the native app with the code it received and its PKCE ' +
      'code_verifier. Returns a new session, exactly like POST /auth/login. ' +
      'A code works once: any failed attempt uses it up. Rate limited per IP.',
  })
  @ApiOkResponse({ type: AuthTokensResponse })
  @ApiErrorResponses({
    400: 'Invalid input, or an unknown, used, expired or mismatched code; every code case returns the same message.',
  })
  async token(
    @Body() body: AppTokenDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.enforceRateLimit(
      response,
      this.authRateLimitService.enforceAppToken(
        request.ip ?? request.socket.remoteAddress ?? 'unknown',
      ),
    );
    return this.appAuthorization.exchange(
      {
        clientId: body.client_id,
        redirectUri: body.redirect_uri,
        code: body.code,
        codeVerifier: body.code_verifier,
      },
      clientOrigin(request),
    );
  }

  private async enforceRateLimit(
    response: Response,
    check: Promise<number | null>,
  ): Promise<void> {
    const retryAfter = await check;
    if (retryAfter !== null) {
      response.setHeader('Retry-After', String(retryAfter));
      throw new HttpException(
        'Too many requests',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}
