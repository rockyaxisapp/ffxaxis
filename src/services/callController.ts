import type { CallProviderHandle } from './callProvider';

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
}

let active: ActiveCall | null = null;

export function setActiveCall(callId: string, handle: CallProviderHandle | null): void {
  active = { callId, handle, startedAt: active?.callId === callId ? active.startedAt : Date.now() };
}

export function getActiveCall(): ActiveCall | null {
  return active;
}

export function getActiveCallHandle(): CallProviderHandle | null {
  return active?.handle ?? null;
}

export function clearActiveCall(): void {
  active = null;
}

/** Ends the active call (disconnect provider handle) and clears the holder. */
export async function endActiveCall(): Promise<void> {
  const handle = active?.handle;
  active = null;
  if (handle) await handle.disconnect().catch(() => undefined);
}