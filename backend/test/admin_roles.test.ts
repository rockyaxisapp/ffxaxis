import assert from 'node:assert/strict';
import test from 'node:test';

import { isPrimarySuperAdmin, isSuperAdmin, primarySuperAdmin, superAdminSet } from '../src/services/admin_roles.js';

test('superAdminSet parses SUPER_ADMIN_EMAILS and PRIMARY_SUPER_ADMIN', () => {
  const prevEmail = process.env.SUPER_ADMIN_EMAILS;
  const prevPrimary = process.env.PRIMARY_SUPER_ADMIN;
  try {
    process.env.SUPER_ADMIN_EMAILS = 'Boss@Example.com, second@example.com';
    process.env.PRIMARY_SUPER_ADMIN = 'primary@example.com';
    const set = superAdminSet();
    assert.ok(set.has('boss@example.com'));
    assert.ok(set.has('second@example.com'));
    assert.ok(set.has('primary@example.com'));
    assert.equal(primarySuperAdmin(), 'primary@example.com');
  } finally {
    if (prevEmail === undefined) delete process.env.SUPER_ADMIN_EMAILS;
    else process.env.SUPER_ADMIN_EMAILS = prevEmail;
    if (prevPrimary === undefined) delete process.env.PRIMARY_SUPER_ADMIN;
    else process.env.PRIMARY_SUPER_ADMIN = prevPrimary;
  }
});

test('isSuperAdmin matches by email or uid', () => {
  const prevEmail = process.env.SUPER_ADMIN_EMAILS;
  try {
    process.env.SUPER_ADMIN_EMAILS = 'boss@example.com,uid-super';
    assert.equal(isSuperAdmin({ uid: 'u1', email: 'BOSS@example.com' }), true);
    assert.equal(isSuperAdmin({ uid: 'uid-super' }), true);
    assert.equal(isSuperAdmin({ uid: 'u2', email: 'random@example.com' }), false);
  } finally {
    if (prevEmail === undefined) delete process.env.SUPER_ADMIN_EMAILS;
    else process.env.SUPER_ADMIN_EMAILS = prevEmail;
  }
});

test('isPrimarySuperAdmin protects the primary account from demotion', () => {
  const prevPrimary = process.env.PRIMARY_SUPER_ADMIN;
  try {
    process.env.PRIMARY_SUPER_ADMIN = 'owner@example.com';
    assert.equal(isPrimarySuperAdmin({ uid: 'x', email: 'owner@example.com' }), true);
    assert.equal(isPrimarySuperAdmin({ uid: 'y', email: 'other@example.com' }), false);
    process.env.PRIMARY_SUPER_ADMIN = '';
    assert.equal(isPrimarySuperAdmin({ uid: 'x', email: 'owner@example.com' }), false);
  } finally {
    if (prevPrimary === undefined) delete process.env.PRIMARY_SUPER_ADMIN;
    else process.env.PRIMARY_SUPER_ADMIN = prevPrimary;
  }
});