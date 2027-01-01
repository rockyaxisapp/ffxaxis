import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { getApps, initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { instrumentFirestore } from './firebase_metrics.js';
import { getEnv } from './env.js';

/**
 * Parses a service-account JSON string, tolerating the common ways it gets
 * mangled when pasted into a hosting dashboard (surrounding quotes, a leading
 * BOM, pretty-printed multi-line JSON, or literal newlines inside private_key).
 */
function parseServiceAccount(raw: string): Record<string, unknown> {
  let text = raw.trim();

  // Strip a UTF-8 BOM.
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);

  const tryParse = (value: string): Record<string, unknown> | null => {
    try {
      const result = JSON.parse(value) as unknown;
      // A double-encoded value parses to a string — unwrap and parse it too.
      if (typeof result === 'string') {
        const inner = JSON.parse(result) as unknown;
        return typeof inner === 'object' && inner !== null
          ? (inner as Record<string, unknown>)
          : null;
      }
      return typeof result === 'object' && result !== null
        ? (result as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  };

  // Try the value as given first (handles both plain and double-encoded JSON).
  const direct = tryParse(text);
  if (direct) return direct;

  // Strip optional wrapping quotes some dashboards add.
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    text = text.trim().slice(1, -1).trim();
    const unquoted = tryParse(text);
    if (unquoted) return unquoted;
  }

  // Pretty-printed JSON pasted literally leaves raw newlines inside string
  // values (most often private_key). Escape any raw newline that sits inside a
  // JSON string literal, then try again.
  const repaired = text.replace(/"(?:[^"\\]|\\.)*"/g, (literal) =>
    literal.replace(/\r?\n/g, '\\n'),
  );
  const repairedParsed = tryParse(repaired);
  if (repairedParsed) return repairedParsed;

  throw new Error(
    'FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON. Paste the service-account file as a single line (newlines escaped as \\n).',
  );
}

/**
 * Initializes the Firebase Admin SDK once per process.
 *
 * Credential resolution order:
 *   1. FIREBASE_SERVICE_ACCOUNT_JSON  (single-line JSON env var — used on Vercel)
 *   2. service-account.json           (backend folder — local dev)
 *   3. GOOGLE_APPLICATION_CREDENTIALS (ADC — Render / GCP)
 */
function initFirebase(): void {
  if (getApps().length > 0) return;

  const env = getEnv();

  if (env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    const parsed = parseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT_JSON);
    initializeApp({
      credential: cert(parsed as Parameters<typeof cert>[0]),
      projectId: env.FIREBASE_PROJECT_ID ?? (parsed.project_id as string | undefined),
    });
    return;
  }

  const localPath = join(
    dirname(fileURLToPath(import.meta.url)),
    '..',
    '..',
    'service-account.json',
  );

  try {
    const parsed = JSON.parse(readFileSync(localPath, 'utf8'));
    initializeApp({
      credential: cert(parsed),
      projectId: env.FIREBASE_PROJECT_ID ?? parsed.project_id,
    });
    return;
  } catch {
    // No local file — fall back to Application Default Credentials.
  }

  initializeApp({
    credential: applicationDefault(),
    projectId: env.FIREBASE_PROJECT_ID,
  });
}

export function firebaseAuth() {
  initFirebase();
  return getAuth();
}

let instrumentedDb: ReturnType<typeof getFirestore> | null = null;

export function firestore() {
  initFirebase();
  if (!instrumentedDb) {
    const raw = getFirestore();
    // Count Firestore document reads so /api/health can show read-reduction stats.
    instrumentedDb = instrumentFirestore(raw);
  }
  return instrumentedDb;
}
