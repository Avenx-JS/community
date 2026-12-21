import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsString, Length, Matches } from 'class-validator';

// RFC 7636: a verifier is 43 to 128 unreserved characters; an S256 challenge
// is the unpadded base64url SHA-256 of it, always 43 characters.
const BASE64URL_43 = /^[A-Za-z0-9_-]{43}$/;
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;

export class CreateAppAuthorizationDto {
  @ApiProperty({ example: 'avenx-vscode' })
  @IsString()
  @Length(1, 64)
  client_id!: string;

  @ApiProperty({ example: 'vscode://avenx-js.avenx/auth' })
  @IsString()
  @Length(1, 255)
  redirect_uri!: string;

  @ApiProperty({ description: 'base64url(SHA-256(code_verifier)).' })
  @IsString()
  @Matches(BASE64URL_43)
  code_challenge!: string;

  @ApiProperty({ enum: ['S256'] })
  @IsIn(['S256'])
  code_challenge_method!: 'S256';
}

export class AppTokenDto {
  @ApiProperty({ example: 'avenx-vscode' })
  @IsString()
  @Length(1, 64)
  client_id!: string;

  @ApiProperty({ example: 'vscode://avenx-js.avenx/auth' })
  @IsString()
  @Length(1, 255)
  redirect_uri!: string;

  @ApiProperty()
  @IsString()
  @Matches(BASE64URL_43)
  code!: string;

  @ApiProperty()
  @IsString()
  @Matches(VERIFIER)
  code_verifier!: string;
}
