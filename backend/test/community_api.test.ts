import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';

import {
  AnnouncementInputSchema,
  CommentInputSchema,
  ReactionInputSchema,
  ReportInputSchema,
} from '../src/schemas/community_schemas.js';

process.env.JWT_SECRET = 'test-session-secret-long-enough-for-validation';
process.env.NODE_ENV = 'test';

const { createApp } = await import('../src/app.js');

test('announcement schema validates content and rejects privileged fields', () => {
  const valid = AnnouncementInputSchema.safeParse({
    title: 'FFx Axis Update',
    description: 'Announcement content',
    categoryId: 'app-updates',
  });
  assert.equal(valid.success, true);

  // Identity/role fields are never accepted from the client.
  const forged = AnnouncementInputSchema.safeParse({
    title: 'FFx Axis Update',
    description: 'content',
    categoryId: 'app-updates',
    authorId: 'attacker',
    authorRole: 'admin',
  });
  assert.equal(forged.success, false);

  assert.equal(
    AnnouncementInputSchema.safeParse({ title: 'ab', description: 'x', categoryId: 'x' }).success,
    false,
  );
});

test('comment/reaction/report schemas enforce limits', () => {
  assert.equal(CommentInputSchema.safeParse({ body: 'hello' }).success, true);
  assert.equal(CommentInputSchema.safeParse({ body: '' }).success, false);
  assert.equal(CommentInputSchema.safeParse({ body: 'x'.repeat(1001) }).success, false);

  assert.equal(ReactionInputSchema.safeParse({ type: 'fire' }).success, true);
  assert.equal(ReactionInputSchema.safeParse({ type: 'heart' }).success, false);
  assert.equal(ReactionInputSchema.safeParse({ type: null }).success, true);

  assert.equal(ReportInputSchema.safeParse({ reason: 'spam' }).success, true);
  assert.equal(ReportInputSchema.safeParse({ reason: 'unknown' }).success, false);
});

test('community routes require a session and admin routes require an admin', async (t) => {
  const server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const requests: Array<[string, RequestInit?]> = [
    ['/api/community/announcements'],
    ['/api/community/announcements', { method: 'POST', body: '{}' }],
    ['/api/community/creators/apply', { method: 'POST', body: '{}' }],
    ['/api/admin/community/overview'],
    ['/api/admin/community/announcements', { method: 'POST', body: '{}' }],
  ];

  for (const [path, init] of requests) {
    const response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    });
    assert.equal(response.status, 401, `${init?.method ?? 'GET'} ${path}`);
  }
});
