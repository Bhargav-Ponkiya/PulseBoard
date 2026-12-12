import { AuthUser } from '@app/common';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  name: string;
  demo: boolean;
}

export interface RefreshTokenPayload {
  sub: string;
  jti: string;
}

export interface AuthResult {
  accessToken: string;
  accessTokenExpiresIn: number;
  user: AuthUser & { createdAt: string };
}

export interface SessionTokens extends AuthResult {
  refreshToken: string | null;
  refreshMaxAgeMs: number;
}
