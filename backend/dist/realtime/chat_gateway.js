import { WebSocketServer } from 'ws';
import { verifySessionToken } from '../lib/session.js';
import { getActiveSession } from '../lib/session_store.js';
import { getMember, listMembers, setPresence, toIso, } from '../services/chat_service.js';
const clients = new Map(); // userId → connections
const roomMembers = new Map(); // conversationId → clients
function send(client, payload) {
    if (client.socket.readyState === 1) {
        client.socket.send(JSON.stringify(payload));
    }
}
function broadcastToRoom(conversationId, payload, exclude) {
    const set = roomMembers.get(conversationId);
    if (!set)
        return;
    for (const client of set) {
        if (client !== exclude)
            send(client, payload);
    }
}
function broadcastToUser(userId, payload, exclude) {
    const set = clients.get(userId);
    if (!set)
        return;
    for (const client of set) {
        if (client !== exclude)
            send(client, payload);
    }
}
function joinRoom(client, conversationId) {
    client.rooms.add(conversationId);
    let set = roomMembers.get(conversationId);
    if (!set) {
        set = new Set();
        roomMembers.set(conversationId, set);
    }
    set.add(client);
}
function leaveRoom(client, conversationId) {
    client.rooms.delete(conversationId);
    const set = roomMembers.get(conversationId);
    if (set) {
        set.delete(client);
        if (set.size === 0)
            roomMembers.delete(conversationId);
    }
}
export function notifyConversation(conversationId, payload) {
    broadcastToRoom(conversationId, payload);
}
export function notifyUser(userId, payload) {
    broadcastToUser(userId, payload);
}
export function isUserOnline(userId) {
    return (clients.get(userId)?.size ?? 0) > 0;
}
let heartbeat = null;
export function attachChatGateway(server) {
    const wss = new WebSocketServer({ server, path: '/ws/chat' });
    wss.on('connection', async (socket, request) => {
        const url = new URL(request.url ?? '', 'http://localhost');
        const token = url.searchParams.get('token') ?? '';
        let userId = '';
        let displayName = '';
        try {
            const claims = verifySessionToken(token);
            const active = claims.jti ? await getActiveSession(claims.jti, claims.sub) : null;
            if (!active)
                throw new Error('revoked');
            userId = claims.sub;
            displayName = claims.displayName ?? claims.email ?? 'Player';
        }
        catch {
            socket.close(4001, 'Unauthorized');
            return;
        }
        const client = {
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
            let event;
            try {
                event = JSON.parse(raw.toString());
            }
            catch {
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
                    if (typeof id !== 'string')
                        continue;
                    if (type === 'unsubscribe') {
                        leaveRoom(client, id);
                        continue;
                    }
                    // Only join rooms the user is actually a member of.
                    try {
                        const member = await getMember(id, userId);
                        if (member)
                            joinRoom(client, id);
                    }
                    catch {
                        // Ignore
                    }
                }
                send(client, { type: 'subscribed', conversationIds: Array.from(client.rooms) });
                return;
            }
            const conversationId = typeof event.conversationId === 'string' ? event.conversationId : '';
            if (type === 'typing' && conversationId) {
                if (!client.rooms.has(conversationId))
                    return;
                broadcastToRoom(conversationId, { type: 'typing', conversationId, userId, isTyping: event.isTyping === true }, client);
                return;
            }
            if (type === 'read' && conversationId) {
                if (!client.rooms.has(conversationId))
                    return;
                try {
                    const now = new Date().toISOString();
                    await broadcastReadReceipt(conversationId, userId, now);
                }
                catch {
                    // Ignore
                }
            }
        });
        socket.on('close', () => {
            for (const room of Array.from(client.rooms))
                leaveRoom(client, room);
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
                if (client.socket.readyState === 1)
                    client.socket.ping();
            }
        }
    }, 30_000);
    heartbeat.unref();
    wss.on('close', () => {
        if (heartbeat)
            clearInterval(heartbeat);
    });
    return wss;
}
async function broadcastReadReceipt(conversationId, userId, readAt) {
    const members = await listMembers(conversationId);
    const member = members.find((m) => m.userId === userId) ?? null;
    if (!member)
        return;
    broadcastToRoom(conversationId, {
        type: 'read',
        conversationId,
        userId,
        readAt,
        lastReadAt: toIso(member.lastReadAt) ?? readAt,
    });
}
//# sourceMappingURL=chat_gateway.js.map