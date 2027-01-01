import { Router } from 'express';

import { ApiError } from '../lib/errors.js';
import { asyncHandler } from '../lib/async_handler.js';
import { requireSession } from '../middleware/auth.js';
import { CallActionSchema, StartCallSchema } from '../schemas/chat_schemas.js';
import {
  createCallSession,
  getActiveGroupCall,
  getCallSession,
  getChatUser,
  getGroup,
  getMember,
  listCallHistory,
  listMembers,
  updateCallStatus,
} from '../services/chat_service.js';
import { createCallToken, deleteRoom, removeParticipant } from '../services/livekit_service.js';
import { notifyConversation, notifyUser } from '../realtime/chat_gateway.js';

export const callRouter = Router();
callRouter.use(requireSession);

function uid(req: Express.Request): string {
  return req.session!.sub;
}

/**
 * POST /api/calls
 * Starts a call (voice/video, private/group) and returns the LiveKit room
 * + a short-lived token for the caller. Other participants are notified over
 * the real-time gateway.
 */
callRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = StartCallSchema.parse(req.body);
    const callerId = uid(req);
    const call = await createCallSession(callerId, input);

    const caller = await getChatUser(callerId);
    const token = await createCallToken({
      room: call.roomName,
      identity: callerId,
      name: caller.realName || caller.username,
      canPublish: true,
      canSubscribe: true,
    });

    // Notify the other participants (or the group) that a call is ringing.
    const members = await listMembers(input.conversationId);
    for (const member of members) {
      if (member.userId === callerId) continue;
      notifyUser(member.userId, {
        type: 'call',
        event: 'ringing',
        call: { ...call, callerName: caller.realName, callerAvatar: caller.avatar },
      });
    }
    // Background push — respects the user's calls preference.
    void (async () => {
      try {
        const { pushCallNotification } = await import('../services/notify_service.js');
        await pushCallNotification({
          call,
          callerName: caller.realName || caller.username,
          callerAvatar: caller.avatar,
          kind: 'ringing',
        });
      } catch {
        // best-effort
      }
    })();

    res.status(201).json({ ok: true, data: { call, token } });
  }),
);

/** GET /api/calls/conversations/:conversationId/active — discover an ongoing group call. */
callRouter.get(
  '/conversations/:conversationId/active',
  asyncHandler(async (req, res) => {
    const conversationId = req.params.conversationId ?? '';
    const member = await getMember(conversationId, uid(req));
    if (!member) throw new ApiError(403, 'not_a_member', 'You are not a member of this conversation');
    res.json({
      ok: true,
      data: { call: await getActiveGroupCall(conversationId) },
    });
  }),
);

/** GET /api/calls/:callId — call state (participants only). */
callRouter.get(
  '/:callId',
  asyncHandler(async (req, res) => {
    const call = await getCallSession(req.params.callId ?? '');
    if (!call) throw new ApiError(404, 'call_not_found', 'Call not found');
    const isParticipant = call.participantIds.includes(uid(req)) || call.callerId === uid(req);
    if (!isParticipant) {
      // Group members not listed as participants may still view an active group call.
      const member = await getMember(call.conversationId, uid(req));
      if (!(member && call.isGroup)) {
        throw new ApiError(403, 'not_a_participant', 'You are not part of this call');
      }
    }
    res.json({ ok: true, data: { call } });
  }),
);

/**
 * POST /api/calls/:callId/token — issues a LiveKit token for an existing call.
 * Only conversation members (or the call's participant list) can obtain one.
 */
callRouter.post(
  '/:callId/token',
  asyncHandler(async (req, res) => {
    const callId = req.params.callId ?? '';
    const userId = uid(req);
    const call = await getCallSession(callId);
    if (!call) throw new ApiError(404, 'call_not_found', 'Call not found');
    if (call.status === 'ended' || call.status === 'rejected') {
      throw new ApiError(410, 'call_ended', 'This call has ended');
    }

    const member = await getMember(call.conversationId, userId);
    const invited = call.participantIds.includes(userId) || call.callerId === userId;
    if (!member && !invited) {
      throw new ApiError(403, 'not_a_participant', 'You are not part of this call');
    }
    if (call.isGroup) {
      const group = await getGroup(call.conversationId);
      if (!group || group.archived) throw new ApiError(400, 'group_archived', 'This group is no longer active');
    }

    const user = await getChatUser(userId);
    // Screen share: any participant may publish screen tracks; group members too.
    const token = await createCallToken({
      room: call.roomName,
      identity: userId,
      name: user.realName || user.username,
      canPublish: true,
      canSubscribe: true,
    });

    // Add this participant to the call session's participant list (for group calls
    // joining an ongoing call, and for call history).
    if (!call.participantIds.includes(userId)) {
      const { firestore } = await import('../lib/firebase.js');
      const { FieldValue } = await import('firebase-admin/firestore');
      await firestore()
        .collection('callSessions')
        .doc(callId)
        .update({ participantIds: FieldValue.arrayUnion(userId) });
    }

    res.json({ ok: true, data: { call, token } });
  }),
);

/** POST /api/calls/:callId/accept | reject | end */
callRouter.post(
  '/:callId/action',
  asyncHandler(async (req, res) => {
    const input = CallActionSchema.parse(req.body);
    const callId = req.params.callId ?? '';
    const userId = uid(req);
    const before = await getCallSession(callId);
    if (!before) throw new ApiError(404, 'call_not_found', 'Call not found');

    const call = await updateCallStatus(userId, callId, input.action);

    // Real-time notifications.
    for (const member of await listMembers(call.conversationId)) {
      if (member.userId === userId) continue;
      notifyUser(member.userId, { type: 'call', event: input.action, call });
    }
    // Missed-call push for callees when a call is rejected or ends without being answered.
    if ((input.action === 'reject' || input.action === 'end') && before.status === 'ringing') {
      void (async () => {
        try {
          const { pushCallNotification } = await import('../services/notify_service.js');
          const { getChatUser } = await import('../services/chat_service.js');
          const caller = await getChatUser(before.callerId);
          await pushCallNotification({
            call: before,
            callerName: caller.realName || caller.username,
            callerAvatar: caller.avatar,
            kind: 'missed',
          });
        } catch {
          // best-effort
        }
      })();
    }

    // LiveKit cleanup: on end, remove the leaving participant; when a 1:1 call
    // is rejected or ended by the caller, close the room.
    if (input.action === 'end' || input.action === 'reject') {
      const identity = userId;
      void removeParticipant(call.roomName, identity);
      if (!call.isGroup || call.status === 'ended' || call.status === 'rejected') {
        void deleteRoom(call.roomName);
      }
    }

    res.json({ ok: true, data: { call } });
  }),
);

/** GET /api/calls — recent call history for the caller. */
callRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const calls = await listCallHistory(uid(req));
    res.json({ ok: true, data: { calls } });
  }),
);
