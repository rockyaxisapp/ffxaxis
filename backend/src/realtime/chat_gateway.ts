import type { IncomingMessage, Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';

import { verifySessionToken } from '../lib/session.js';
import { getActiveSession } from '../lib/session_store.js';
import {
  getMember,
  listMembers,
  setPresence,
  toIso,
  type MemberRecord,
} from '../services/chat_service.js';

/**
 * Real-time chat gateway.
 *
 *   ws(s)://host/ws/chat?token=<session JWT>
 *
 * Client → server events (JSON):
 *   { type: 'subscribe', conversationIds: [...] }   — join rooms (membership checked)
 *   { type: 'unsubscribe', conversationIds: [...] }
 *   { type: 'typing', conversationId, isTyping }
 *   { type: 'read', conversationId }
 *   { type: 'ping' }
 *
 * Server → client events (JSON):
 *   { type: 'ready', userId, presence }
 *   { type: 'message', conversationId, message }        — new message
 *   { type: 'message:update', conversationId, message } — edited/deleted/reaction
 *   { type: 'typing', conversationId, userId, isTyping }
 *   { type: 'presence', userId, online, lastSeenAt }
 *   { type: 'read', conversationId, userId, readAt }
 *   { type: 'call', event, call }                       — ringing/accept/reject/end
 *   { type: 'pong' }
 */

interface Client {
  socket: WebSocket;
  userId: string;
  displayName: string;
  rooms: Set<string>;
  alive: boolean;
}

const clients = new Map<string, Set<Client>>(); // userId → connections
const roomMembers = new Map<string, Set<Client>>(); // conversationId → clients

function send(client: Client, payload: unknown): void {
  if (client.socket.readyState === 1) {
    client.socket.send(JSON.stringify(payload));
  }
}

function broadcastToRoom(conversationId: string, payload: unknown, exclude?: Client): void {
  const set = roomMembers.get(conversationId);
  if (!set) return;
  for (const client of set) {
    if (client !== exclude) send(client, payload);
  }
}

function broadcastToUser(userId: string, payload: unknown, exclude?: Client): void {
  const set = clients.get(userId);
  if (!set) return;
  for (const client of set) {
    if (client !== exclude) send(client, payload);
  }
}

function joinRoom(client: Client, conversationId: string): void {
  client.rooms.add(conversationId);
  let set = roomMembers.get(conversationId);
  if (!set) {
    set = new Set();
    roomMembers.set(conversationId, set);
  }
  set.add(client);
}

function leaveRoom(client: Client, conversationId: string): void {
  client.rooms.delete(conversationId);
  const set = roomMembers.get(conversationId);
  if (set) {
    set.delete(client);
    if (set.size === 0) roomMembers.delete(conversationId);
  }
}

export function notifyConversation(conversationId: string, payload: unknown): void {
  broadcastToRoom(conversationId, payload);
}

export function notifyUser(userId: string, payload: unknown): void {
  broadcastToUser(userId, payload);
}

export function isUserOnline(userId: string): boolean {
  return (clients.get(userId)?.size ?? 0) > 0;
}

let heartbeat: NodeJS.Timeout | null = null;

export function attachChatGateway(server: Server): WebSocketServer {
  const wss = new WebSocketServer({ server, path: '/ws/chat' });

  wss.on('connection', async (socket: WebSocket, request: IncomingMessage) => {
    const url = new URL(request.url ?? '', 'http://localhost');
    const token = url.searchParams.get('token') ?? '';
    let userId = '';
    let displayName = '';

    try {
      const claims = verifySessionToken(token);
      const active = claims.jti ? await getActiveSession(claims.jti, claims.sub) : null;
      if (!active) throw new Error('revoked');
      userId = claims.sub;
      displayName = claims.displayName ?? claims.email ?? 'Player';
    } catch {
      socket.close(4001, 'Unauthorized');
      return;
    }

    const client: Client = {
      socket,
      userId,
      displayName,
      rooms: new Set(),
      alive: true,
    };

    let userSet = clients.get(userId);
    if (!userSet) {
      userSet = new Set();
      clients.set(userId, userSet);
    }
    userSet.add(client);

    // Mark online on first connection.
    const wasOffline = userSet.size === 1;
    void setPresence(userId, 'online').catch(() => undefined);
    if (wasOffline) {
      for (const [candidate, set] of clients) {
        for (const other of set) {
          if (other.rooms.size > 0) {
            send(other, { type: 'presence', userId, online: true, lastSeenAt: new Date().toISOString() });
          }
        }
        void candidate;
      }
    }

    send(client, { type: 'ready', userId, presence: 'online' });

    socket.on('message', async (raw) => {
      client.alive = true;
      let event: Record<string, unknown>;
      try {
        event = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }
      const type = String(event.type ?? '');

      if (type === 'ping') {
        send(client, { type: 'pong' });
        return;
      }

      if (type === 'subscribe' || type === 'unsubscribe') {
        const ids = Array.isArray(event.conversationIds) ? event.conversationIds : [];
        for (const id of ids) {
          if (typeof id !== 'string') continue;
          if (type === 'unsubscribe') {
            leaveRoom(client, id);
            continue;
          }
          // Only join rooms the user is actually a member of.
          try {
            const member = await getMember(id, userId);
            if (member) joinRoom(client, id);
          } catch {
            // Ignore
          }
        }
        send(client, { type: 'subscribed', conversationIds: Array.from(client.rooms) });
        return;
      }

      const conversationId = typeof event.conversationId === 'string' ? event.conversationId : '';

      if (type === 'typing' && conversationId) {
        if (!client.rooms.has(conversationId)) return;
        broadcastToRoom(
          conversationId,
          { type: 'typing', conversationId, userId, isTyping: event.isTyping === true },
          client,
        );
        return;
      }

      if (type === 'read' && conversationId) {
        if (!client.rooms.has(conversationId)) return;
        try {
          const now = new Date().toISOString();
          await broadcastReadReceipt(conversationId, userId, now);
        } catch {
          // Ignore
        }
      }
    });

    socket.on('close', () => {
      for (const room of Array.from(client.rooms)) leaveRoom(client, room);
      const set = clients.get(userId);
      if (set) {
        set.delete(client);
        if (set.size === 0) {
          clients.delete(userId);
          void setPresence(userId, 'offline').catch(() => undefined);
          const now = new Date().toISOString();
          for (const [, otherSet] of clients) {
            for (const other of otherSet) {
              send(other, { type: 'presence', userId, online: false, lastSeenAt: now });
            }
          }
        }
      }
    });
  });

  heartbeat = setInterval(() => {
    for (const set of clients.values()) {
      for (const client of set) {
        if (!client.alive) {
          client.socket.terminate();
          continue;
        }
        client.alive = false;
        if (client.socket.readyState === 1) client.socket.ping();
      }
    }
  }, 30_000);
  heartbeat.unref();

  wss.on('close', () => {
    if (heartbeat) clearInterval(heartbeat);
  });

  return wss;
}

async function broadcastReadReceipt(
  conversationId: string,
  userId: string,
  readAt: string,
): Promise<void> {
  const members = await listMembers(conversationId);
  const member: MemberRecord | null = members.find((m) => m.userId === userId) ?? null;
  if (!member) return;
  broadcastToRoom(conversationId, {
    type: 'read',
    conversationId,
    userId,
    readAt,
    lastReadAt: toIso(member.lastReadAt) ?? readAt,
  });
}
