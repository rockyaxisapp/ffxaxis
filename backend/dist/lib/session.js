import jwt from 'jsonwebtoken';
import { getEnv } from './env.js';
const JWT_ISSUER = 'ffx-axis-backend';
const JWT_AUDIENCE = 'ffx-axis-app';
export function signSessionToken(claims) {
    const env = getEnv();
    return jwt.sign(claims, env.JWT_SECRET, {
        expiresIn: env.JWT_EXPIRES_IN,
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
    });
}
export function verifySessionToken(token) {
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
        role: decoded.role === 'admin' || decoded.role === 'moderator' ? decoded.role : 'user',
        displayName: typeof decoded.displayName === 'string' ? decoded.displayName : undefined,
        photoUrl: typeof decoded.photoUrl === 'string' ? decoded.photoUrl : undefined,
        provider: typeof decoded.provider === 'string' ? decoded.provider : undefined,
    };
}
/** Milliseconds until the session expires (from the token's `exp` claim). */
export function tokenMaxAgeMs(expiresIn) {
    const match = /^(\d+)([smhd])$/.exec(expiresIn.trim());
    if (!match)
        return 7 * 24 * 60 * 60 * 1000;
    const value = Number(match[1]);
    const unit = match[2];
    const multipliers = {
        s: 1000,
        m: 60 * 1000,
        h: 60 * 60 * 1000,
        d: 24 * 60 * 60 * 1000,
    };
    return value * (multipliers[unit ?? 'd'] ?? 24 * 60 * 60 * 1000);
}
//# sourceMappingURL=session.js.map