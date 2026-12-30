import 'dotenv/config';
import { z } from 'zod';
/**
 * Validated environment configuration.
 * The process refuses to boot with a clear message if something critical
 * is missing, instead of failing deep inside a request handler.
 */
const EnvSchema = z.object({
    NODE_ENV: z
        .enum(['development', 'test', 'production'])
        .default('development'),
    PORT: z.coerce.number().int().positive().default(8080),
    CORS_ORIGINS: z.string().default('*'),
    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
    JWT_EXPIRES_IN: z.string().default('1h'),
    FIREBASE_SERVICE_ACCOUNT_JSON: z.string().optional(),
    FIREBASE_PROJECT_ID: z.string().optional(),
    /** Public Firebase Web API key — used for server-side Identity Toolkit calls. */
    FIREBASE_WEB_API_KEY: z.string().optional(),
    GOOGLE_APPLICATION_CREDENTIALS: z.string().optional(),
    /** Cloudinary (server-side media uploads for the store). */
    CLOUDINARY_URL: z.string().optional(),
    CLOUDINARY_CLOUD_NAME: z.string().optional(),
    CLOUDINARY_API_KEY: z.string().optional(),
    CLOUDINARY_API_SECRET: z.string().optional(),
    /** LiveKit (SFU + TURN) for chat voice/video/group calls + screen share. */
    LIVEKIT_URL: z.string().optional(),
    LIVEKIT_API_KEY: z.string().optional(),
    LIVEKIT_API_SECRET: z.string().optional(),
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(30),
});
let cached = null;
export function getEnv() {
    if (cached)
        return cached;
    const parsed = EnvSchema.safeParse(process.env);
    if (!parsed.success) {
        const issues = parsed.error.issues
            .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
            .join('\n');
        throw new Error(`Invalid environment configuration:\n${issues}`);
    }
    cached = parsed.data;
    return cached;
}
export function isProduction() {
    return getEnv().NODE_ENV === 'production';
}
export function allowedOrigins() {
    const raw = getEnv().CORS_ORIGINS.trim();
    if (raw === '*' || raw === '')
        return true;
    return raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
}
//# sourceMappingURL=env.js.map