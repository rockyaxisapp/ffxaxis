import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';

import {
  FeedAttachmentSchema,
  FeedCommentInputSchema,
  FeedPostInputSchema,
  FeedPostUpdateSchema,
  FeedPostsQuerySchema,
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
  assert.equal(FeedCommentInputSchema.safeParse({ body: ' ', }).success, false);
  assert.equal(FeedCommentInputSchema.safeParse({ body: 'x'.repeat(1001) }).success, false);
  assert.equal(FeedCommentInputSchema.safeParse({ body: 'Reply', parentId: 'comment-1' }).success, true);
  assert.equal(FeedCommentInputSchema.safeParse({ body: 'Reply', parentId: '' }).success, false);
});

test('feed posts default to public, general category and accept private posts', () => {
  const parsed = FeedPostInputSchema.parse({ title: 'T', description: 'D' });
  assert.equal(parsed.category, 'general');
  assert.equal(parsed.isPrivate, false);
  assert.equal(FeedPostInputSchema.safeParse({ title: 'T', description: 'D', isPrivate: true, category: 'tips_tricks' }).success, true);
  for (const category of ['general', 'gaming', 'lifestyle', 'tips_tricks', 'showcase', 'question']) {
    assert.equal(FeedPostInputSchema.safeParse({ title: 'T', description: 'D', category }).success, true, category);
  }
  assert.equal(FeedPostInputSchema.safeParse({ title: 'T', description: 'D', category: 'nope' }).success, false);
  assert.equal(FeedPostInputSchema.safeParse({ title: 'T', description: 'D', category: 'tips' }).success, false);
  assert.equal(FeedPostInputSchema.safeParse({ title: 'T', description: 'D', isPrivate: 'yes' }).success, false);
});

test('feed post updates accept partial patches and reject empty ones', () => {
  assert.equal(FeedPostUpdateSchema.safeParse({ isPrivate: true }).success, true);
  assert.equal(FeedPostUpdateSchema.safeParse({ title: 'Edited', category: 'lifestyle' }).success, true);
  assert.equal(FeedPostUpdateSchema.safeParse({}).success, false);
  assert.equal(FeedPostUpdateSchema.safeParse({ authorId: 'x' }).success, false);
  assert.equal(FeedPostUpdateSchema.safeParse({ title: '' }).success, false);
});

test('feed list query supports scope, category, search and paging', () => {
  const defaults = FeedPostsQuerySchema.parse({});
  assert.equal(defaults.scope, 'all');
  assert.equal(defaults.limit, 20);

  const filtered = FeedPostsQuerySchema.parse({
    scope: 'mine',
    category: 'showcase',
    q: '  ak  ',
    cursor: 'abc',
    limit: '10',
    facets: '0',
  });
  assert.equal(filtered.scope, 'mine');
  assert.equal(filtered.category, 'showcase');
  assert.equal(filtered.q, 'ak');
  assert.equal(filtered.limit, 10);
  assert.equal(filtered.facets, '0');

  assert.equal(FeedPostsQuerySchema.safeParse({ scope: 'everyone' }).success, false);
  assert.equal(FeedPostsQuerySchema.safeParse({ scope: 'private' }).success, false);
  assert.equal(FeedPostsQuerySchema.safeParse({ category: 'nope' }).success, false);
  assert.equal(FeedPostsQuerySchema.safeParse({ limit: '51' }).success, false);
  assert.equal(FeedPostsQuerySchema.safeParse({ q: 'x'.repeat(81) }).success, false);
  assert.equal(FeedPostsQuerySchema.safeParse({ unknown: true }).success, false);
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
    ['/api/feed/posts/post-1/comments/comment-1/replies'],
    ['/api/feed/posts/post-1', { method: 'PATCH', body: '{}' }],
    ['/api/feed/posts/post-1', { method: 'DELETE' }],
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
