import { forwardRef, Module } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AppAuthorizationController } from './app-authorization.controller';
import { AppAuthorizationService } from './app-authorization.service';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { DatabaseModule } from '../database/database.module';
import { EmailModule } from '../email/email.module';
import { UsersModule } from '../users/users.module';
import { AdminGuard } from './admin.guard';
import { AccountEmailController } from './account-email.controller';
import { EmailVerificationService } from './email-verification.service';
import { RefreshTokenCookie } from './refresh-token-cookie';
import { SessionEvents } from './session-events';
import { NameAvailabilityService } from '../common/name-availability.service';

@Module({
  imports: [DatabaseModule, EmailModule, forwardRef(() => UsersModule)],
  providers: [
    AuthService,
    AppAuthorizationService,
    AuthGuard,
    AdminGuard,
    AuthRateLimitService,
    EmailVerificationService,
    NameAvailabilityService,
    RefreshTokenCookie,
    SessionEvents,
  ],
  controllers: [
    AuthController,
    AccountEmailController,
    AppAuthorizationController,
  ],
  exports: [
    AuthGuard,
    AdminGuard,
    AuthService,
    AuthRateLimitService,
    RefreshTokenCookie,
    SessionEvents,
  ],
})
export class AuthModule {}
