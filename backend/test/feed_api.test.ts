import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';

import {
  FeedAttachmentSchema,
  FeedCommentInputSchema,
  FeedPostInputSchema,
} from '../src/schemas/feed_schemas.js';

process.env.JWT_SECRET = 'test-session-secret-long-enough-for-validation';
process.env.NODE_ENV = 'test';

const { createApp } = await import('../src/app.js');

test('feed schemas accept normal posts and enforce media and comment limits', () => {
  const attachment = {
    type: 'image',
    url: 'https://res.cloudinary.com/example/image/upload/feed.png',
    name: 'feed.png',
    size: 1024,
  };
  assert.equal(FeedAttachmentSchema.safeParse(attachment).success, true);
  assert.equal(
    FeedPostInputSchema.safeParse({
      title: 'New setup',
      description: 'Sharing my new gaming setup with the community.',
    }).success,
    true,
  );
  assert.equal(
    FeedPostInputSchema.safeParse({
      title: 'New setup',
      description: 'Sharing my new gaming setup with the community.',
      attachments: Array(4).fill(attachment),
    }).success,
    true,
  );
  assert.equal(
    FeedPostInputSchema.safeParse({
      title: 'New setup',
      description: 'Sharing my new gaming setup with the community.',
      attachments: Array(5).fill(attachment),
    }).success,
    false,
  );
  assert.equal(
    FeedPostInputSchema.safeParse({
      title: 'New setup',
      description: 'Sharing my new gaming setup with the community.',
      authorId: 'not-client-controlled',
    }).success,
    false,
  );
  assert.equal(FeedCommentInputSchema.safeParse({ body: 'Nice setup!' }).success, true);
  assert.equal(FeedCommentInputSchema.safeParse({ body: ' ' }).success, false);
  assert.equal(FeedCommentInputSchema.safeParse({ body: 'x'.repeat(1001) }).success, false);
});

test('feed endpoints require a signed-in session', async (t) => {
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
    ['/api/feed/posts'],
    ['/api/feed/posts', { method: 'POST', body: '{}' }],
    ['/api/feed/posts/post-1/like', { method: 'POST' }],
    ['/api/feed/posts/post-1/comments'],
    ['/api/feed/uploads', { method: 'POST' }],
  ];

  for (const [path, init] of requests) {
    const response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    });
    assert.equal(response.status, 401, `${init?.method ?? 'GET'} ${path}`);
  }
});
