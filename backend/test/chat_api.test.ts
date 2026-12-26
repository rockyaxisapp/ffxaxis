import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';

import {
  AdminGroupCreateSchema,
  EditMessageSchema,
  PrivacySettingsSchema,
  ReportSchema,
  SendMessageSchema,
} from '../src/schemas/chat_schemas.js';

process.env.JWT_SECRET = 'test-session-secret-long-enough-for-validation';
process.env.NODE_ENV = 'test';

const { createApp } = await import('../src/app.js');

test('message schema validates type, text and attachments', () => {
  assert.equal(SendMessageSchema.safeParse({ text: 'hello' }).success, true);
  assert.equal(SendMessageSchema.safeParse({ type: 'image', attachment: { url: 'https://res.cloudinary.com/x.jpg', size: 100 } }).success, true);
  // private fields must not be accepted from the client
  assert.equal(
    SendMessageSchema.safeParse({ text: 'hi', senderId: 'someone-else' }).success,
    false,
  );
  assert.equal(
    SendMessageSchema.safeParse({ type: 'image', attachment: { url: 'javascript:alert(1)' } }).success,
    false,
  );
  assert.equal(EditMessageSchema.safeParse({ text: '' }).success, false);
});

test('privacy and report schemas are strict', () => {
  assert.equal(PrivacySettingsSchema.safeParse({ showOnlineStatus: false }).success, true);
  assert.equal(PrivacySettingsSchema.safeParse({ showOnlineStatus: 'yes' }).success, false);
  assert.equal(ReportSchema.safeParse({ targetType: 'message', targetId: 'm1', reason: 'spam' }).success, true);
  assert.equal(ReportSchema.safeParse({ targetType: 'message', targetId: 'm1', reason: 'nope' }).success, false);
});

test('admin group schema defaults are safe', () => {
  const parsed = AdminGroupCreateSchema.safeParse({ name: 'Official Group' });
  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.equal(parsed.data.isOfficial, true);
    assert.equal(parsed.data.isGloballyPinned, false);
    assert.equal(parsed.data.visibility, 'public');
  }
});

test('chat and admin chat routes reject unauthenticated requests', async (t) => {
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
    ['/api/chats/conversations'],
    ['/api/chats/conversations/x/messages', { method: 'POST', body: '{}' }],
    ['/api/chats/privacy'],
    ['/api/chats/reports', { method: 'POST', body: '{}' }],
    ['/api/calls'],
    ['/api/admin/chats/overview'],
    ['/api/admin/chats/groups', { method: 'POST', body: '{}' }],
  ];
  for (const [path, init] of requests) {
    const response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    });
    assert.equal(response.status, 401, `${init?.method ?? 'GET'} ${path}`);
  }
});
