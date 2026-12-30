import jwt from 'jsonwebtoken';
import { getEnv } from './env.js';

export interface SessionClaims {
  sub: string; // Firebase uid
  /** Unique session id, matches a `sessions/{jti}` record that controls revocation. */
  jti?: string;
  email?: string;
  role: 'user' | 'admin' | 'moderator';
  displayName?: string;
  photoUrl?: string;
  provider?: string;
}

const JWT_ISSUER = 'ffx-axis-backend';
const JWT_AUDIENCE = 'ffx-axis-app';

export function signSessionToken(claims: SessionClaims): string {
  const env = getEnv();
  return jwt.sign(claims, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  });
}

export function verifySessionToken(token: string): SessionClaims {
  const env = getEnv();
  const decoded = jwt.verify(token, env.JWT_SECRET, {
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  });

  if (typeof decoded !== 'object' || decoded === null || typeof decoded.sub !== 'string') {
    throw new Error('Invalid token payload');
  }

  return {
    sub: decoded.sub,
    jti: typeof decoded.jti === 'string' ? decoded.jti : undefined,
    email: typeof decoded.email === 'string' ? decoded.email : undefined,
    role:
      decoded.role === 'admin' || decoded.role === 'moderator' ? decoded.role : 'user',
    displayName: typeof decoded.displayName === 'string' ? decoded.displayName : undefined,
    photoUrl: typeof decoded.photoUrl === 'string' ? decoded.photoUrl : undefined,
    provider: typeof decoded.provider === 'string' ? decoded.provider : undefined,
  };
}

/** Milliseconds until the session expires (from the token's `exp` claim). */
export function tokenMaxAgeMs(expiresIn: string): number {
  const match = /^(\d+)([smhd])$/.exec(expiresIn.trim());
  if (!match) return 7 * 24 * 60 * 60 * 1000;

  const value = Number(match[1]);
  const unit = match[2];
  const multipliers: Record<string, number> = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };
  return value * (multipliers[unit ?? 'd'] ?? 24 * 60 * 60 * 1000);
}
