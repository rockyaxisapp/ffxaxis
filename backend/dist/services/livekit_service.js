import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';
import { ApiError } from '../lib/errors.js';
import { getEnv } from '../lib/env.js';
export function getLiveKitConfig() {
    const env = getEnv();
    if (!env.LIVEKIT_URL || !env.LIVEKIT_API_KEY || !env.LIVEKIT_API_SECRET)
        return null;
    return {
        url: env.LIVEKIT_URL.replace(/^https?:\/\//, 'wss://').replace(/\/+$/, ''),
        apiKey: env.LIVEKIT_API_KEY,
        apiSecret: env.LIVEKIT_API_SECRET,
    };
}
export function requireLiveKitConfig() {
    const config = getLiveKitConfig();
    if (!config) {
        throw new ApiError(503, 'calls_not_configured', 'Voice and video calls are not configured on this server');
    }
    return config;
}
/**
 * Issues a short-lived LiveKit access token for a room. The caller must have
 * already been authorised (conversation membership + call session) by the
 * chat service.
 */
export async function createCallToken(params) {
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
export async function removeParticipant(room, identity) {
    const config = getLiveKitConfig();
    if (!config)
        return;
    try {
        const client = new RoomServiceClient(config.url.replace(/^wss:\/\//, 'https://'), config.apiKey, config.apiSecret);
        await client.removeParticipant(room, identity);
    }
    catch {
        // Best-effort: LiveKit closes the room when empty.
    }
}
/** Ends a room for everyone (used when the call is ended). */
export async function deleteRoom(room) {
    const config = getLiveKitConfig();
    if (!config)
        return;
    try {
        const client = new RoomServiceClient(config.url.replace(/^wss:\/\//, 'https://'), config.apiKey, config.apiSecret);
        await client.deleteRoom(room);
    }
    catch {
        // Best-effort.
    }
}
//# sourceMappingURL=livekit_service.js.map