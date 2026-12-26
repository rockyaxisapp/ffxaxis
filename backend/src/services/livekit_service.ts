import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';

import { ApiError } from '../lib/errors.js';
import { getEnv } from '../lib/env.js';

/**
 * LiveKit (SFU + TURN) integration for chat calls.
 *
 * This module is the ONLY place that knows about the provider. The mobile app
 * receives short-lived access tokens + the wss URL from the backend and never
 * sees the LiveKit API secret. To swap providers later, re-implement this
 * module (and `createCallToken` response shape) without touching the rest of
 * the Chats module.
 */

export interface LiveKitConfig {
  url: string;
  apiKey: string;
  apiSecret: string;
}

export function getLiveKitConfig(): LiveKitConfig | null {
  const env = getEnv();
  if (!env.LIVEKIT_URL || !env.LIVEKIT_API_KEY || !env.LIVEKIT_API_SECRET) return null;
  return {
    url: env.LIVEKIT_URL.replace(/^https?:\/\//, 'wss://').replace(/\/+$/, ''),
    apiKey: env.LIVEKIT_API_KEY,
    apiSecret: env.LIVEKIT_API_SECRET,
  };
}

export function requireLiveKitConfig(): LiveKitConfig {
  const config = getLiveKitConfig();
  if (!config) {
    throw new ApiError(
      503,
      'calls_not_configured',
      'Voice and video calls are not configured on this server',
    );
  }
  return config;
}

export interface IssuedCallToken {
  url: string;
  room: string;
  token: string;
  expiresInSeconds: number;
}

/**
 * Issues a short-lived LiveKit access token for a room. The caller must have
 * already been authorised (conversation membership + call session) by the
 * chat service.
 */
export async function createCallToken(params: {
  room: string;
  identity: string;
  name: string;
  /** Publish permission: can the participant send audio/video/screen? */
  canPublish: boolean;
  canSubscribe: boolean;
  ttlSeconds?: number;
}): Promise<IssuedCallToken> {
  const config = requireLiveKitConfig();
  const ttl = params.ttlSeconds ?? 60 * 60; // 1 hour max per token

  const token = new AccessToken(config.apiKey, config.apiSecret, {
    identity: params.identity,
    name: params.name,
    ttl,
  });
  token.addGrant({
    room: params.room,
    roomJoin: true,
    canPublish: params.canPublish,
    canSubscribe: params.canSubscribe,
    canPublishData: true,
  });

  return {
    url: config.url,
    room: params.room,
    token: await token.toJwt(),
    expiresInSeconds: ttl,
  };
}

/** Removes a participant from a room (used when ending/removing from a call). */
export async function removeParticipant(room: string, identity: string): Promise<void> {
  const config = getLiveKitConfig();
  if (!config) return;
  try {
    const client = new RoomServiceClient(config.url.replace(/^wss:\/\//, 'https://'), config.apiKey, config.apiSecret);
    await client.removeParticipant(room, identity);
  } catch {
    // Best-effort: LiveKit closes the room when empty.
  }
}

/** Ends a room for everyone (used when the call is ended). */
export async function deleteRoom(room: string): Promise<void> {
  const config = getLiveKitConfig();
  if (!config) return;
  try {
    const client = new RoomServiceClient(config.url.replace(/^wss:\/\//, 'https://'), config.apiKey, config.apiSecret);
    await client.deleteRoom(room);
  } catch {
    // Best-effort.
  }
}
