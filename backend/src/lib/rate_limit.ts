import type { RequestHandler } from 'express';
import * as helmetModule from 'helmet';
import * as rateLimitModule from 'express-rate-limit';

/**
 * Vercel-build-safe accessors for `helmet` and `express-rate-limit`.
 *
 * Both packages ship ESM `.mjs` code with a CJS `.d.cts`/`.d.mts` type split.
 * A plain default import can resolve to the CJS namespace type on some build
 * machines (Vercel's), producing TS2349 ("this expression is not callable").
 * Reading `.default` from the namespace at runtime behaves identically in ESM
 * and CJS and never depends on which declaration file TypeScript picked.
 */
type HelmetFactory = (options?: Record<string, unknown>) => RequestHandler;
type RateLimitFactory = (options?: Record<string, unknown>) => RequestHandler;

export const helmet = (helmetModule as unknown as { default: HelmetFactory }).default;
export const rateLimit = (rateLimitModule as unknown as { default: RateLimitFactory }).default;