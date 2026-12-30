import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { getApps, initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getEnv } from './env.js';
/**
 * Initializes the Firebase Admin SDK once per process.
 *
 * Credential resolution order:
 *   1. FIREBASE_SERVICE_ACCOUNT_JSON  (single-line JSON env var — used on Vercel)
 *   2. service-account.json           (backend folder — local dev)
 *   3. GOOGLE_APPLICATION_CREDENTIALS (ADC — Render / GCP)
 */
function initFirebase() {
    if (getApps().length > 0)
        return;
    const env = getEnv();
    if (env.FIREBASE_SERVICE_ACCOUNT_JSON) {
        const parsed = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON);
        initializeApp({
            credential: cert(parsed),
            projectId: env.FIREBASE_PROJECT_ID ?? parsed.project_id,
        });
        return;
    }
    const localPath = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'service-account.json');
    try {
        const parsed = JSON.parse(readFileSync(localPath, 'utf8'));
        initializeApp({
            credential: cert(parsed),
            projectId: env.FIREBASE_PROJECT_ID ?? parsed.project_id,
        });
        return;
    }
    catch {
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
export function firestore() {
    initFirebase();
    return getFirestore();
}
//# sourceMappingURL=firebase.js.map