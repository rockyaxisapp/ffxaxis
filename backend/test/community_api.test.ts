import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';

import {
  AnnouncementInputSchema,
  CommentInputSchema,
  JoinUsLinksSchema,
  ReactionInputSchema,
  ReportInputSchema,
} from '../src/schemas/community_schemas.js';
import {
  SupportReplyInputSchema,
  SupportStatusInputSchema,
  SupportTicketInputSchema,
} from '../src/schemas/support_schemas.js';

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

test('Join Us links support custom platforms and validate entries', () => {
  const links = [{ id: 'discord', label: 'Discord', url: 'https://discord.gg/ffxaxis' }];
  const parsed = JoinUsLinksSchema.safeParse(links);
  assert.equal(parsed.success, true);
  if (parsed.success) assert.equal(parsed.data[0]?.handle, '');
  assert.equal(JoinUsLinksSchema.safeParse([]).success, true);
  assert.equal(
    JoinUsLinksSchema.safeParse([{ ...links[0], url: 'javascript:alert(1)' }]).success,
    false,
  );
  assert.equal(
    JoinUsLinksSchema.safeParse([links[0], { ...links[0], label: 'Duplicate' }]).success,
    false,
  );
  assert.equal(JoinUsLinksSchema.safeParse([{ ...links[0], extra: 'field' }]).success, false);
  assert.equal(
    JoinUsLinksSchema.safeParse(
      Array.from({ length: 21 }, (_, index) => ({ ...links[0], id: `link-${index}` })),
    ).success,
    false,
  );
});

test('support ticket and reply schemas enforce categories, attachment limits, and status values', () => {
  const input = {
    category: 'technical_issue',
    title: 'Cannot update profile',
    description: 'The profile form displays an error after saving.',
    attachments: [{
      type: 'image',
      url: 'https://res.cloudinary.com/example/image/upload/support.png',
      name: 'support.png',
      size: 1024,
    }],
  };
  assert.equal(SupportTicketInputSchema.safeParse(input).success, true);
  assert.equal(SupportTicketInputSchema.safeParse({ ...input, category: 'unknown' }).success, false);
  assert.equal(SupportTicketInputSchema.safeParse({ ...input, attachments: Array(5).fill(input.attachments[0]) }).success, false);
  assert.equal(SupportTicketInputSchema.safeParse({ ...input, attachments: [{ ...input.attachments[0], url: 'javascript:alert(1)' }] }).success, false);
  assert.equal(SupportReplyInputSchema.safeParse({ body: 'We are checking this for you.' }).success, true);
  assert.equal(SupportReplyInputSchema.safeParse({ body: '' }).success, false);
  assert.equal(SupportStatusInputSchema.safeParse({ status: 'resolved' }).success, true);
  assert.equal(SupportStatusInputSchema.safeParse({ status: 'success' }).success, false);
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
    ['/api/community/join-us-links'],
    ['/api/community/announcements', { method: 'POST', body: '{}' }],
    ['/api/community/creators/apply', { method: 'POST', body: '{}' }],
    ['/api/support/tickets'],
    ['/api/support/uploads', { method: 'POST' }],
    ['/api/admin/community/overview'],
    ['/api/admin/community/join-us-links'],
    ['/api/admin/community/announcements', { method: 'POST', body: '{}' }],
    ['/api/admin/support/tickets'],
  ];

  for (const [path, init] of requests) {
    const response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    });
    assert.equal(response.status, 401, `${init?.method ?? 'GET'} ${path}`);
  }
});
