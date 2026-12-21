import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { findAppClient, isAllowedRedirect } from './app-clients';
import {
  AuthService,
  hashOpaqueToken,
  MYSQL_POOL,
  type AuthResponse,
} from './auth.service';
import type { ClientOrigin } from './client-origin';

export const APP_CODE_TTL_SECONDS = 300;

// One message for every way an exchange can fail, so a caller cannot tell an
// unknown code from a used, expired or mismatched one.
export const INVALID_APP_CODE_MESSAGE =
  'The sign-in code is invalid or has expired. Sign in again.';

export const INSERT_APP_CODE_SQL =
  'INSERT INTO auth_app_codes (code_hash, user_id, client_id, redirect_uri, code_challenge, expires_at) VALUES (?, ?, ?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND))';
export const LOCK_APP_CODE_SQL =
  'SELECT user_id, client_id, redirect_uri, code_challenge, used_at, expires_at <= UTC_TIMESTAMP() AS expired FROM auth_app_codes WHERE code_hash = ? FOR UPDATE';
export const USE_APP_CODE_SQL =
  'UPDATE auth_app_codes SET used_at = UTC_TIMESTAMP() WHERE code_hash = ? AND used_at IS NULL';

interface AppCodeRow extends RowDataPacket {
  user_id: string;
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  used_at: Date | string | null;
  expired: number | string | boolean;
}

export interface AppAuthorizationRequest {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
}

export interface AppTokenRequest {
  clientId: string;
  redirectUri: string;
  code: string;
  codeVerifier: string;
}

export function s256(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

function sameText(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Browser sign-in for native apps, as OAuth 2.0 for native apps (RFC 8252)
// with PKCE (RFC 7636), reduced to what one first-party app needs: the signed-in
// web page asks for a code, the browser hands it to the app's redirect URI, and
// the app exchanges it, with the verifier only it knows, for its own session.
@Injectable()
export class AppAuthorizationService {
  constructor(
    @Inject(MYSQL_POOL) private readonly pool: Pool,
    private readonly authService: AuthService,
  ) {}

  async authorize(
    userId: string,
    request: AppAuthorizationRequest,
  ): Promise<{ code: string; redirect_uri: string; expires_in: number }> {
    const client = findAppClient(request.clientId);
    if (!client) {
      throw new BadRequestException('Unknown client_id.');
    }
    if (!isAllowedRedirect(client, request.redirectUri)) {
      throw new BadRequestException(
        'redirect_uri is not registered for this client.',
      );
    }

    const code = randomBytes(32).toString('base64url');
    await this.pool.execute<ResultSetHeader>(INSERT_APP_CODE_SQL, [
      hashOpaqueToken(code),
      userId,
      client.id,
      request.redirectUri,
      request.codeChallenge,
      APP_CODE_TTL_SECONDS,
    ]);
    return {
      code,
      redirect_uri: request.redirectUri,
      expires_in: APP_CODE_TTL_SECONDS,
    };
  }

  async exchange(
    request: AppTokenRequest,
    origin: ClientOrigin,
  ): Promise<AuthResponse> {
    const invalid = () => new BadRequestException(INVALID_APP_CODE_MESSAGE);
    const codeHash = hashOpaqueToken(request.code);
    const connection = await this.pool.getConnection();
    let userId: string;
    let transactionStarted = false;
    try {
      await connection.beginTransaction();
      transactionStarted = true;
      const [rows] = await connection.execute<AppCodeRow[]>(LOCK_APP_CODE_SQL, [
        codeHash,
      ]);
      const row = rows[0];
      const expired =
        row !== undefined &&
        (row.expired === true || Number(row.expired) === 1);
      if (!row || row.used_at !== null || expired) {
        throw invalid();
      }
      // A wrong verifier burns the code too: one guess per code.
      await connection.execute<ResultSetHeader>(USE_APP_CODE_SQL, [codeHash]);
      await connection.commit();
      transactionStarted = false;

      if (
        row.client_id !== request.clientId ||
        row.redirect_uri !== request.redirectUri ||
        !sameText(row.code_challenge, s256(request.codeVerifier))
      ) {
        throw invalid();
      }
      userId = row.user_id;
    } catch (error) {
      if (transactionStarted) {
        await connection.rollback();
      }
      throw error;
    } finally {
      connection.release();
    }

    const session = await this.authService.createSessionForUser(userId, origin);
    if (!session) {
      throw invalid();
    }
    return session;
  }
}
