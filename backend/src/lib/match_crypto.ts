import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

import { getEnv } from '../lib/env.js';

/**
 * Symmetric encryption for sensitive match room credentials (AES-256-GCM).
 *
 * The key is derived from the existing backend `JWT_SECRET` so deployments
 * work without extra configuration. A dedicated `MATCH_CREDENTIALS_SECRET`
 * env var is recommended for production and takes precedence when present.
 *
 * Stored shape (all strings, Firestore-friendly):
 *   { iv, tag, data } — base64 encoded. Never returned to clients.
 */
function key(): Buffer {
  const env = process.env.MATCH_CREDENTIALS_SECRET?.trim();
  const secret = env && env.length >= 32 ? env : getEnv().JWT_SECRET;
  return createHash('sha256').update(`ffx-axis:match-credentials:${secret}`).digest();
}

export interface EncryptedValue {
  iv: string;
  tag: string;
  data: string;
}

export function encryptSecret(plain: string): EncryptedValue {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return { iv: iv.toString('base64'), tag: tag.toString('base64'), data: data.toString('base64') };
}

export function decryptSecret(encrypted: EncryptedValue | null | undefined): string {
  if (!encrypted?.iv || !encrypted.data || !encrypted.tag) return '';
  try {
    const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(encrypted.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(encrypted.tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(encrypted.data, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

/** Constant-time-ish comparison helper for credential strings. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}