import type { CallProviderHandle } from './callProvider';
import { stopCallContinuity } from './callContinuity';

export interface ActiveCallMetadata {
  kind: 'voice' | 'video';
  isGroup: boolean;
  conversationId: string;
  role: 'caller' | 'callee';
  peerName?: string;
}

export interface ActiveCallControls {
  muted: boolean;
  cameraOn: boolean;
  speakerOn: boolean;
  sharing: boolean;
}

/**
 * Global active-call holder.
 *
 * Keeps the LiveKit handle alive across screen unmounts so navigating away
 * (back button, home, other tabs) does NOT end the call. The CallScreen reads
 * this handle on mount and only disconnects when the user explicitly ends the
 * call (or the call is disconnected remotely).
 */
interface ActiveCall {
  callId: string;
  handle: CallProviderHandle | null;
  startedAt: number;
  metadata: ActiveCallMetadata;
  controls: ActiveCallControls;
}

let active: ActiveCall | null = null;
let callSlotClaimed = false;

export function claimCallSlot(): boolean {
  if (active || callSlotClaimed) return false;
  callSlotClaimed = true;
  return true;
}

export function releaseCallSlot(): void {
  callSlotClaimed = false;
}

export function reserveActiveCall(callId: string, metadata: ActiveCallMetadata): boolean {
  if (active && active.callId !== callId) return false;
  active = {
    callId,
    handle: active?.callId === callId ? active.handle : null,
    startedAt: active?.callId === callId ? active.startedAt : Date.now(),
    metadata,
    controls: active?.callId === callId
      ? active.controls
      : { muted: false, cameraOn: metadata.kind === 'video', speakerOn: metadata.kind === 'video', sharing: false },
  };
  callSlotClaimed = false;
  return true;
}

export function setActiveCall(
  callId: string,
  handle: CallProviderHandle | null,
  metadata?: ActiveCallMetadata,
): boolean {
  if (active && active.callId !== callId) return false;
  const previous = active?.callId === callId ? active : null;
  active = {
    callId,
    handle,
    startedAt: previous?.startedAt ?? Date.now(),
    metadata: metadata ?? previous?.metadata ?? {
      kind: 'voice',
      isGroup: false,
      conversationId: '',
      role: 'caller',
    },
    controls: previous?.controls ?? {
      muted: false,
      cameraOn: (metadata?.kind ?? 'voice') === 'video',
      speakerOn: (metadata?.kind ?? 'voice') === 'video',
      sharing: false,
    },
  };
  callSlotClaimed = false;
  return true;
}

export function updateActiveCallControls(
  callId: string,
  controls: Partial<ActiveCallControls>,
): void {
  if (!active || active.callId !== callId) return;
  active = { ...active, controls: { ...active.controls, ...controls } };
}

export function getActiveCall(): ActiveCall | null {
  return active;
}

export function getActiveCallHandle(): CallProviderHandle | null {
  return active?.handle ?? null;
}

export function clearActiveCall(callId?: string): void {
  if (callId && active?.callId !== callId) return;
  active = null;
  callSlotClaimed = false;
  void stopCallContinuity().catch((error) => {
    console.warn('[call] failed to stop Android call service:', error);
  });
}

/** Ends the active call (disconnect provider handle) and clears the holder. */
export async function endActiveCall(callId?: string): Promise<void> {
  if (callId && active?.callId !== callId) return;
  const handle = active?.handle;
  active = null;
  callSlotClaimed = false;
  try {
    if (handle) await handle.disconnect();
  } finally {
    await stopCallContinuity();
  }
}