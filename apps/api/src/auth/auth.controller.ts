import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiExtraModels,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import {
  ApiAuthenticated,
  ApiErrorResponses,
  ErrorResponse,
} from '../common/openapi';
import {
  AuthTokensResponse,
  CookieAuthTokensResponse,
  PasswordForgotResponse,
  SessionListResponse,
} from './auth.responses';
import { clientOrigin } from './client-origin';
import { SafeRouteParamPipe } from '../common/safe-route-param.pipe';
import { ApiRouteParam } from '../common/openapi';
import { AuthGuard } from './auth.guard';
import type { AuthenticatedRequest } from './auth.guard';
import { AllowRestricted } from './allow-restricted.decorator';
import { AuthService } from './auth.service';
import type { AuthResponse } from './auth.service';
import { RefreshTokenCookie } from './refresh-token-cookie';
import type { CookieAuthResponse } from './refresh-token-cookie';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { RefreshDto } from './dto/refresh.dto';
import type { RefreshTokenDelivery } from './dto/refresh-token-delivery.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { NameAvailabilityService } from '../common/name-availability.service';
import {
  NameAvailabilityResponse,
  UsernameAvailabilityQueryDto,
} from '../common/name-availability.dto';

export const PASSWORD_FORGOT_MESSAGE =
  'If that address has an account, a password reset email has been sent.';

// Set on the answers of register, login and refresh.
const tokensResponse = {
  description:
    'With refreshTokenDelivery cookie, the body has no refreshToken: it is ' +
    'in the Set-Cookie header.',
  schema: {
    anyOf: [
      { $ref: getSchemaPath(AuthTokensResponse) },
      { $ref: getSchemaPath(CookieAuthTokensResponse) },
    ],
  },
  headers: {
    'Set-Cookie': {
      description:
        'refresh_token, only with refreshTokenDelivery cookie: HttpOnly, ' +
        'Secure, SameSite=Strict, limited to the auth routes, expiring at ' +
        'refreshTokenExpiresAt.',
      schema: { type: 'string' as const },
    },
  },
};
const COOKIE_FORBIDDEN =
  'refreshTokenDelivery is cookie, and the request is not a same-origin ' +
  'browser request.';

@ApiTags('auth')
@ApiExtraModels(AuthTokensResponse, CookieAuthTokensResponse)
@Controller('auth')
export class AuthController {
  constructor(
    private readonly nameAvailability: NameAvailabilityService,
    private readonly authService: AuthService,
    private readonly authRateLimitService: AuthRateLimitService,
    private readonly refreshCookie: RefreshTokenCookie,
  ) {}

  // Public: registration reveals the same, after a whole form. Its own
  // per-IP bucket (AUTH_USERNAME_AVAILABLE_IP_*) throttles the oracle.
  @Get('username-available')
  @ApiOperation({
    summary: 'Check whether a username is available',
    description:
      'For a registration form, while the user types. Always 200 with ' +
      '{ available, reason? }: reason is taken (compared case-insensitively, ' +
      'as the unique index does), invalid (by the rules of POST ' +
      '/auth/register, never a 400) or reserved (a route name). A deleted ' +
      "account's username is free again: deletion renames the account. " +
      'Public, and rate-limited per IP (AUTH_USERNAME_AVAILABLE_IP_*, 30 a ' +
      'minute) apart from the attempts POST /auth/register counts.',
  })
  @ApiOkResponse({ type: NameAvailabilityResponse })
  @ApiErrorResponses({ 400: 'A query parameter other than username.' })
  usernameAvailable(@Query() query: UsernameAvailabilityQueryDto) {
    return this.nameAvailability.username(query.username);
  }

  @Post('register')
  @ApiOperation({
    summary: 'Register an account',
    description: 'Rate limited per client IP, username, and email.',
  })
  @ApiCreatedResponse(tokensResponse)
  @ApiErrorResponses({
    400: 'Invalid registration data, or a reserved username (GET /auth/username-available tells beforehand).',
    403: COOKIE_FORBIDDEN,
    409: 'Registration could not be completed.',
  })
  async register(
    @Body() body: RegisterDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponse | CookieAuthResponse> {
    const { refreshTokenDelivery, ...input } = body;
    this.assertDeliveryAllowed(request, refreshTokenDelivery);
    await this.enforceRateLimit(
      response,
      this.authRateLimitService.enforceRegistration(
        this.clientIp(request),
        body.username,
        body.email,
      ),
    );
    return this.deliver(
      response,
      await this.authService.register(input, clientOrigin(request)),
      refreshTokenDelivery,
    );
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Log in',
    description:
      'Accepts a username or email as identifier. Rate limited per client ' +
      'IP and identifier. A suspended or banned account signs in too, so ' +
      'that it can appeal (POST /appeals): the response then carries ' +
      'restriction, and the session reaches only the routes available to ' +
      'restricted accounts.',
  })
  @ApiOkResponse(tokensResponse)
  @ApiErrorResponses({ 400: 'Invalid login data.', 403: COOKIE_FORBIDDEN })
  @ApiUnauthorizedResponse({
    type: ErrorResponse,
    description: 'Invalid credentials.',
  })
  async login(
    @Body() body: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponse | CookieAuthResponse> {
    const { refreshTokenDelivery, ...input } = body;
    this.assertDeliveryAllowed(request, refreshTokenDelivery);
    await this.enforceRateLimit(
      response,
      this.authRateLimitService.enforceLogin(
        this.clientIp(request),
        body.identifier,
      ),
    );
    return this.deliver(
      response,
      await this.authService.login(input, clientOrigin(request)),
      refreshTokenDelivery,
    );
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Rotate tokens',
    description:
      'Exchanges a refresh token for a new token pair. Each refresh token ' +
      'is single-use; presenting a used one revokes the whole session. ' +
      'restriction is present while the account is suspended or banned. ' +
      'With refreshTokenDelivery cookie, the token is read from the cookie ' +
      'and the new one set there; a 401 clears it.',
  })
  @ApiOkResponse(tokensResponse)
  @ApiErrorResponses({
    400:
      'Invalid refresh token format, or a refreshToken together with ' +
      'refreshTokenDelivery cookie.',
    403: COOKIE_FORBIDDEN,
  })
  @ApiUnauthorizedResponse({
    type: ErrorResponse,
    description: 'Missing cookie, or invalid, expired, or reused token.',
  })
  async refresh(
    @Body() body: RefreshDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponse | CookieAuthResponse> {
    const { refreshTokenDelivery } = body;
    this.assertDeliveryAllowed(request, refreshTokenDelivery);
    const refreshToken = this.presentedRefreshToken(body, request);
    await this.enforceRateLimit(
      response,
      this.authRateLimitService.enforceRefresh(
        this.clientIp(request),
        refreshToken,
      ),
    );
    try {
      return this.deliver(
        response,
        await this.authService.refresh(refreshToken, clientOrigin(request)),
        refreshTokenDelivery,
      );
    } catch (error) {
      if (
        refreshTokenDelivery === 'cookie' &&
        error instanceof UnauthorizedException
      ) {
        this.refreshCookie.clear(response);
      }
      throw error;
    }
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(AuthGuard)
  @AllowRestricted()
  @ApiOperation({
    summary: 'Log out this session',
    description: 'Also available to suspended and banned accounts.',
  })
  @ApiAuthenticated({ allowRestricted: true })
  @ApiNoContentResponse({ description: 'The current session is revoked.' })
  async logout(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.authService.logout(request.accessToken);
    this.refreshCookie.clearIfSent(request, response);
  }

  @Get('sessions')
  @UseGuards(AuthGuard)
  @AllowRestricted()
  @ApiOperation({
    summary: 'List your sessions',
    description:
      'Every signed-in session of the account: when it started, when its ' +
      'tokens were last rotated (accurate to the 15-minute access token), ' +
      'the network it was last used from (an IPv4 /24 or IPv6 /48, never ' +
      'the full address) and its user agent. current marks the session of ' +
      'this request. Never a token. Also available to suspended and banned ' +
      'accounts.',
  })
  @ApiAuthenticated({ allowRestricted: true })
  @ApiOkResponse({ type: SessionListResponse })
  listSessions(@Req() request: AuthenticatedRequest) {
    return this.authService.listSessions(request.user.id, request.accessToken);
  }

  @Delete('sessions/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(AuthGuard)
  @AllowRestricted()
  @ApiOperation({
    summary: 'End one session',
    description:
      'Revokes its access token and its refresh token at once: the next ' +
      'refresh with it is refused. Ending the current session is a logout. ' +
      "Another account's session is 404. Also available to suspended and " +
      'banned accounts.',
  })
  @ApiAuthenticated({ allowRestricted: true })
  @ApiRouteParam('id', 'id', 'Session ID, from GET /auth/sessions.')
  @ApiNoContentResponse({ description: 'The session is ended.' })
  @ApiErrorResponses({
    400: 'Invalid session ID.',
    404: 'Session not found, already ended, or not yours.',
  })
  async revokeSession(
    @Param('id', new SafeRouteParamPipe('id')) id: string,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    // Asked first: afterwards the session is gone.
    const endsThisSession =
      this.refreshCookie.read(request) !== null &&
      (await this.authService.isCurrentSession(request.accessToken, id));
    await this.authService.revokeSession(request.user.id, id);
    if (endsThisSession) {
      this.refreshCookie.clear(response);
    }
  }

  @Post('logout-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(AuthGuard)
  @AllowRestricted()
  @ApiOperation({
    summary: 'Log out all sessions',
    description: 'Also available to suspended and banned accounts.',
  })
  @ApiAuthenticated({ allowRestricted: true })
  @ApiNoContentResponse({
    description: 'All sessions of the user are revoked.',
  })
  async logoutAll(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.authService.logoutAll(request.user.id);
    this.refreshCookie.clearIfSent(request, response);
  }

  @Post('password/change')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(AuthGuard)
  // A suspended or banned user must still be able to replace a compromised
  // password: restrictions limit participation, not account hygiene.
  @AllowRestricted()
  @ApiOperation({
    summary: 'Change your password',
    description:
      'Verifies `current_password` and replaces it with `new_password`. On ' +
      'success **every session of the account is revoked, including the ' +
      'one that made this request**: the access token used here is refused ' +
      'on its next use, every refresh token is rejected, and no new tokens ' +
      'are returned. Sign in again with the new password. Also available to ' +
      'suspended and banned accounts. Rate limited per client IP and account.',
  })
  @ApiAuthenticated({
    allowRestricted: true,
    unauthorized: 'Incorrect current password.',
  })
  @ApiNoContentResponse({
    description:
      'The password is changed and all sessions, including this one, are ' +
      'revoked.',
  })
  @ApiErrorResponses({
    400: 'Invalid input, or the new password equals the current one.',
    409: 'The password was changed concurrently; nothing was written.',
  })
  async changePassword(
    @Body() body: ChangePasswordDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.enforceRateLimit(
      response,
      this.authRateLimitService.enforcePasswordChange(
        this.clientIp(request),
        request.user.id,
      ),
    );
    await this.authService.changePassword(
      request.user.id,
      body.current_password,
      body.new_password,
    );
    this.refreshCookie.clearIfSent(request, response);
  }

  @Post('password/forgot')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Request a password reset',
    description:
      '**Always returns the same 200 response**, whether or not the address ' +
      'has an account, the account is restricted, or the email could be sent, ' +
      'so it cannot be used to test which addresses exist. If the address ' +
      'matches an account, a single-use reset token is sent to it and any ' +
      'earlier token stops working. Rate limited per client IP and address.',
  })
  @ApiOkResponse({ type: PasswordForgotResponse })
  @ApiErrorResponses({
    400: 'Missing or malformed email, or unknown property.',
  })
  async forgotPassword(
    @Body() body: ForgotPasswordDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<PasswordForgotResponse> {
    await this.enforceRateLimit(
      response,
      this.authRateLimitService.enforcePasswordForgot(
        this.clientIp(request),
        body.email,
      ),
    );
    await this.authService.forgotPassword(body.email);
    return { message: PASSWORD_FORGOT_MESSAGE };
  }

  @Post('password/reset')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Reset a password with an emailed token',
    description:
      'Replaces the password and revokes every session of the account. ' +
      'Returns no tokens: sign in with `POST /auth/login`, because a reset ' +
      'link must not work as a sign-in. A suspended or banned account may ' +
      'reset but is still refused at login. Rate limited per client IP and ' +
      'token.',
  })
  @ApiNoContentResponse({
    description: 'The password is replaced and all sessions are revoked.',
  })
  @ApiErrorResponses({
    400:
      'Invalid input, or an unknown, expired or already used token; all three ' +
      'token cases return the same message.',
  })
  async resetPassword(
    @Body() body: ResetPasswordDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.enforceRateLimit(
      response,
      this.authRateLimitService.enforcePasswordReset(
        this.clientIp(request),
        body.token,
      ),
    );
    await this.authService.resetPassword(body.token, body.new_password);
    this.refreshCookie.clearIfSent(request, response);
  }

  private assertDeliveryAllowed(
    request: Request,
    delivery: RefreshTokenDelivery | undefined,
  ): void {
    if (delivery === 'cookie') {
      this.refreshCookie.assertSameOrigin(request);
    }
  }

  private deliver(
    response: Response,
    session: AuthResponse,
    delivery: RefreshTokenDelivery | undefined,
  ): AuthResponse | CookieAuthResponse {
    return delivery === 'cookie'
      ? this.refreshCookie.deliver(response, session)
      : session;
  }

  // From exactly one place. A token from the cookie is thereby always
  // answered with a cookie, never with a token in the body.
  private presentedRefreshToken(body: RefreshDto, request: Request): string {
    if (body.refreshTokenDelivery !== 'cookie') {
      // Present: RefreshDto requires it in this mode.
      return body.refreshToken!;
    }
    if (body.refreshToken !== undefined) {
      throw new BadRequestException(
        'refreshToken must not be sent with refreshTokenDelivery cookie',
      );
    }
    const token = this.refreshCookie.read(request);
    if (token === null) {
      throw new UnauthorizedException('Refresh token cookie required');
    }
    return token;
  }

  private clientIp(request: Request): string {
    return request.ip ?? request.socket.remoteAddress ?? 'unknown';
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
