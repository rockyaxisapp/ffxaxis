import assert from 'node:assert/strict';
import test from 'node:test';

import { decideUpdate } from '../src/services/app_release_service.js';
import {
  CreateAppReleaseSchema,
  ReleaseNoteSchema,
  RELEASE_NOTE_LINKS,
} from '../src/schemas/app_release_schemas.js';
import { approximateCoordinate } from '../src/services/user_service.js';
import { distanceCategory } from '../src/services/nearby_player_service.js';

test('decideUpdate: no update when the client is already at/above the latest version', () => {
  assert.deepEqual(decideUpdate(10, { versionCode: 10, minSupportedVersionCode: 5 }), { updateAvailable: false, mandatory: false });
  assert.deepEqual(decideUpdate(11, { versionCode: 10, minSupportedVersionCode: 5 }), { updateAvailable: false, mandatory: false });
  assert.deepEqual(decideUpdate(1, null), { updateAvailable: false, mandatory: false });
});

test('decideUpdate: optional update when above minimum supported but below latest', () => {
  // installed 6 >= min 5, latest 10 → optional
  assert.deepEqual(decideUpdate(6, { versionCode: 10, minSupportedVersionCode: 5 }), { updateAvailable: true, mandatory: false });
});

test('decideUpdate: mandatory update when installed below minSupportedVersionCode', () => {
  // installed 4 < min 5 → mandatory
  assert.deepEqual(decideUpdate(4, { versionCode: 10, minSupportedVersionCode: 5 }), { updateAvailable: true, mandatory: true });
  // installed equals minimum → NOT mandatory
  assert.deepEqual(decideUpdate(5, { versionCode: 10, minSupportedVersionCode: 5 }), { updateAvailable: true, mandatory: false });
});

test('CreateAppReleaseSchema validates required fields and defaults', () => {
  const ok = CreateAppReleaseSchema.safeParse({ versionName: '1.2.0', versionCode: 12 });
  assert.equal(ok.success, true);
  if (ok.success) {
    assert.equal(ok.data.minSupportedVersionCode, 0);
    assert.equal(ok.data.mandatory, false);
    assert.equal(ok.data.published, false);
    assert.deepEqual(ok.data.releaseNotes, []);
  }
  assert.equal(CreateAppReleaseSchema.safeParse({ versionName: '1.2.0' }).success, false); // versionCode required
  assert.equal(CreateAppReleaseSchema.safeParse({ versionName: '1.2.0', versionCode: 0 }).success, false);
  assert.equal(CreateAppReleaseSchema.safeParse({ versionName: '1.2.0', versionCode: 1, sha256: 'nothex' }).success, false);
  assert.equal(
    CreateAppReleaseSchema.safeParse({ versionName: '1.2.0', versionCode: 1, sha256: 'a'.repeat(64) }).success,
    true,
  );
});

test('ReleaseNoteSchema allows only safe internal destinations', () => {
  assert.equal(ReleaseNoteSchema.safeParse({ section: 'New Features', items: ['Nearby Players'], link: 'nearby_players' }).success, true);
  assert.equal(ReleaseNoteSchema.safeParse({ section: 'New Features', items: ['x'], link: 'https://evil.example' }).success, false);
  assert.equal(ReleaseNoteSchema.safeParse({ section: 'New Features', link: 'matches', linkTargetId: 'm-1' }).success, true);
  assert.ok(RELEASE_NOTE_LINKS.includes('nearby_players'));
});

test('approximateCoordinate rounds to a ~1 km grid', () => {
  assert.equal(approximateCoordinate(27.717245), 27.72);
  assert.equal(approximateCoordinate(85.32402), 85.32);
  // Two nearby exact points collapse to the same approximate coordinate.
  assert.equal(approximateCoordinate(27.717245), approximateCoordinate(27.71812));
});

test('distanceCategory maps distances to broad privacy-safe buckets', () => {
  assert.equal(distanceCategory(0.5), 'under_2km');
  assert.equal(distanceCategory(2), 'under_2km');
  assert.equal(distanceCategory(2.1), 'under_5km');
  assert.equal(distanceCategory(5), 'under_5km');
  assert.equal(distanceCategory(5.1), 'under_10km');
  assert.equal(distanceCategory(9.9), 'under_10km');
});