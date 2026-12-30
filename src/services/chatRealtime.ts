import { Platform } from 'react-native';

import { getSessionToken } from './apiClient';

/**
 * Real-time chat socket (WS to the shared backend at `/ws/chat`).
 *
 * Authenticated with the same backend session JWT (sent as a query param —
 * React Native's WebSocket cannot set custom headers). Keeps one connection
 * for the app, auto-reconnects with backoff, and re-subscribes to rooms.
 *
 * Events (JSON): message, message:update, message:delete, message:reaction,
 * typing, presence, read, call.
 */

export type RealtimeEvent =
  | { type: 'ready'; userId: string }
  | { type: 'subscribed'; conversationIds: string[] }
  | { type: 'message'; conversationId: string; message: unknown }
  | { type: 'message:update'; conversationId: string; message: unknown }
  | { type: 'message:delete'; conversationId: string; messageId: string; mode: 'me' | 'all'; by: string }
  | { type: 'message:reaction'; conversationId: string; messageId: string; reactions: Record<string, string[]> }
  | { type: 'typing'; conversationId: string; userId: string; isTyping: boolean }
  | { type: 'presence'; userId: string; online: boolean; lastSeenAt: string }
  | { type: 'read'; conversationId: string; userId: string; readAt: string }
  | { type: 'call'; event: string; call: unknown }
  | { type: 'match'; event: string; title?: string; body?: string; matchId?: string }
  | { type: 'match:counters'; matchId?: string }
  | { type: 'pong' };

type Listener = (event: RealtimeEvent) => void;

function getWsUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (configured) {
    return `${configured.replace(/^http/, 'ws').replace(/\/+$/, '')}/ws/chat`;
  }
  // Dev defaults (see apiClient.getBaseUrl): Android emulator → 10.0.2.2.
  if (__DEV__) {
    if (Platform.OS === 'android') return 'ws://10.0.2.2:8080/ws/chat';
    return 'ws://localhost:8080/ws/chat';
  }
  return '';
}

class ChatRealtime {
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private rooms = new Set<string>();
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private closed = false;

  connect(): void {
    const token = getSessionToken();
    if (!token) return;
    const base = getWsUrl();
    if (!base) return;

    // Idempotent: a socket already connecting/open must not be replaced, otherwise
    // in-flight events (e.g. an incoming call) on the first socket would be lost.
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.closed = false;
    try {
      this.ws = new WebSocket(`${base}?token=${encodeURIComponent(token)}`);
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.ws.onopen = () => {
      this.reconnectAttempt = 0;
      if (this.rooms.size > 0) this.send({ type: 'subscribe', conversationIds: Array.from(this.rooms) });
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => this.send({ type: 'ping' }), 25_000);
    };

    this.ws.onmessage = (event) => {
      try {
        const payload = JSON.parse(String(event.data)) as RealtimeEvent;
        for (const listener of this.listeners) listener(payload);
      } catch {
        // Ignore malformed frames.
      }
    };

    this.ws.onclose = () => {
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.ws = null;
      if (!this.closed) this.scheduleReconnect();
    };

    this.ws.onerror = () => {
      // onclose follows and handles reconnect.
    };
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    const delay = Math.min(30_000, 1000 * 2 ** this.reconnectAttempt);
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  disconnect(): void {
    this.closed = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.reconnectTimer = null;
    this.pingTimer = null;
    try {
      this.ws?.close();
    } catch {
      // Ignore.
    }
    this.ws = null;
  }

  send(payload: Record<string, unknown>): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  subscribe(conversationIds: string[]): void {
    for (const id of conversationIds) this.rooms.add(id);
    this.send({ type: 'subscribe', conversationIds });
  }

  unsubscribe(conversationIds: string[]): void {
    for (const id of conversationIds) this.rooms.delete(id);
    this.send({ type: 'unsubscribe', conversationIds });
  }

  setTyping(conversationId: string, isTyping: boolean): void {
    this.send({ type: 'typing', conversationId, isTyping });
  }

  markRead(conversationId: string): void {
    this.send({ type: 'read', conversationId });
  }

  addListener(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }
}

export const chatRealtime = new ChatRealtime();
