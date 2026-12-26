import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ForgotPasswordSchema,
  LoginSchema,
  RegisterWithProfileSchema,
} from '../src/schemas/auth_schemas.js';

test('login schema requires a valid email and non-empty password', () => {
  assert.equal(LoginSchema.safeParse({ email: 'user@example.com', password: 'secret' }).success, true);
  assert.equal(LoginSchema.safeParse({ email: 'not-an-email', password: 'secret' }).success, false);
  assert.equal(LoginSchema.safeParse({ email: 'user@example.com', password: '' }).success, false);
  // Strict: unexpected fields (e.g. uid injection) are rejected.
  assert.equal(
    LoginSchema.safeParse({ email: 'user@example.com', password: 'secret', uid: 'attacker' }).success,
    false,
  );
});

test('forgot-password schema accepts only an email', () => {
  assert.equal(ForgotPasswordSchema.safeParse({ email: 'user@example.com' }).success, true);
  assert.equal(ForgotPasswordSchema.safeParse({ email: 'nope' }).success, false);
  assert.equal(
    ForgotPasswordSchema.safeParse({ email: 'user@example.com', redirectUrl: 'https://evil' }).success,
    false,
  );
});

test('registration schema enforces password strength and profile rules', () => {
  const base = {
    email: 'new@example.com',
    password: 'secret123',
    realName: 'Test Player',
    username: 'test_player',
    ign: 'Player One',
    gameUid: '123456789',
    gameRegion: 'India',
  };
  assert.equal(RegisterWithProfileSchema.safeParse(base).success, true);

  assert.equal(
    RegisterWithProfileSchema.safeParse({ ...base, password: 'short1' }).success,
    false,
  );
  assert.equal(
    RegisterWithProfileSchema.safeParse({ ...base, password: 'allletters' }).success,
    false,
  );
  assert.equal(
    RegisterWithProfileSchema.safeParse({ ...base, username: 'not valid' }).success,
    false,
  );
  // Strict: caller cannot choose a uid or role.
  assert.equal(
    RegisterWithProfileSchema.safeParse({ ...base, uid: 'attacker-selected' }).success,
    false,
  );
  assert.equal(
    RegisterWithProfileSchema.safeParse({ ...base, role: 'admin' }).success,
    false,
  );
});
