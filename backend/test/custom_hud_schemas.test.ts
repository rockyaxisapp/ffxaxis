import assert from 'node:assert/strict';
import test from 'node:test';

import { CustomHudInputSchema, CustomHudPatchSchema } from '../src/schemas/custom_hud_schemas.js';

const validHud = {
  youtuberName: 'Axis Player',
  profileImageUrl: 'https://images.example.com/creator.jpg',
  server: 'India',
  hudCode: '1234-5678-9012',
};

test('custom HUD schema accepts creator details and defaults optional notes', () => {
  const result = CustomHudInputSchema.safeParse(validHud);
  assert.equal(result.success, true);
  if (result.success) {
    assert.equal(result.data.description, '');
    assert.equal(result.data.note, '');
  }
});

test('the same creator can have distinct HUD codes for different servers', () => {
  const indiaHud = CustomHudInputSchema.safeParse(validHud);
  const brazilHud = CustomHudInputSchema.safeParse({ ...validHud, server: 'Brazil', hudCode: 'different-code' });
  assert.equal(indiaHud.success, true);
  assert.equal(brazilHud.success, true);
});

test('custom HUD schema rejects invalid image URLs and untrusted admin fields', () => {
  assert.equal(
    CustomHudInputSchema.safeParse({ ...validHud, profileImageUrl: 'file:///creator.jpg' }).success,
    false,
  );
  assert.equal(CustomHudInputSchema.safeParse({ ...validHud, id: 'attacker' }).success, false);
});

test('custom HUD patch requires at least one valid editable field', () => {
  assert.equal(CustomHudPatchSchema.safeParse({ server: 'Brazil' }).success, true);
  assert.equal(CustomHudPatchSchema.safeParse({}).success, false);
  assert.equal(CustomHudPatchSchema.safeParse({ isAdmin: true }).success, false);
});
