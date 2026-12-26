import assert from 'node:assert/strict';
import test from 'node:test';

process.env.JWT_SECRET = 'test-session-secret-long-enough-for-validation';
process.env.NODE_ENV = 'test';

const { signSessionToken, verifySessionToken } = await import('../src/lib/session.js');

test('session tokens round-trip the subject, role and jti', () => {
  const token = signSessionToken({
    sub: 'uid-123',
    jti: 'session-abc',
    email: 'user@example.com',
    role: 'user',
    displayName: 'Player',
    provider: 'password',
  });
  const claims = verifySessionToken(token);
  assert.equal(claims.sub, 'uid-123');
  assert.equal(claims.jti, 'session-abc');
  assert.equal(claims.email, 'user@example.com');
  assert.equal(claims.role, 'user');
  assert.equal(claims.provider, 'password');
});

test('session tokens cannot be tampered with', () => {
  const token = signSessionToken({ sub: 'uid-123', jti: 'session-abc', role: 'user' });
  const [header, payload, signature] = token.split('.');
  const forgedPayload = Buffer.from(
    JSON.stringify({ ...JSON.parse(Buffer.from(payload!, 'base64url').toString()), sub: 'admin-uid' }),
  ).toString('base64url');

  assert.throws(() => verifySessionToken(`${header}.${forgedPayload}.${signature}`));
});

test('unknown roles fall back to user', () => {
  const token = signSessionToken({
    sub: 'uid-123',
    role: 'superadmin' as unknown as 'user',
  });
  assert.equal(verifySessionToken(token).role, 'user');
});
