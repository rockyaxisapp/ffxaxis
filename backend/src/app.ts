import express, { type Express, type Request, type Response } from 'express';
import cors from 'cors';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { helmet, rateLimit } from './lib/rate_limit.js';
import { getCacheStats } from './lib/cache.js';
import { getFirestoreReadStats } from './lib/firebase_metrics.js';
import { allowedOrigins, getEnv } from './lib/env.js';
import { errorHandler, notFoundHandler } from './lib/errors.js';
import { authRouter } from './routes/auth_routes.js';
import { userRouter } from './routes/user_routes.js';
import { sensiRouter } from './routes/sensi_routes.js';
import { adminRouter } from './routes/admin_routes.js';
import { communityRouter } from './routes/community_routes.js';
import { communityAdminRouter } from './routes/community_admin_routes.js';
import { chatRouter } from './routes/chat_routes.js';
import { chatAdminRouter } from './routes/chat_admin_routes.js';
import { groupRouter, groupAdminRouter } from './routes/group_access_routes.js';
import { creatorMatchRouter, creatorMatchAdminRouter } from './routes/creator_match_routes.js';
import { cronRouter } from './routes/cron_routes.js';
import { callRouter } from './routes/call_routes.js';
import { teammateRouter } from './routes/teammate_routes.js';
import { supportRouter } from './routes/support_routes.js';
import { supportAdminRouter } from './routes/support_admin_routes.js';
import { feedRouter } from './routes/feed_routes.js';
import { esportsRouter } from './routes/esports_routes.js';
import { esportsAdminRouter } from './routes/esports_admin_routes.js';
import { matchRouter } from './routes/match_routes.js';
import { matchAdminRouter } from './routes/match_admin_routes.js';
import { adminUsersRouter } from './routes/admin_users_routes.js';
import { homeRouter } from './routes/home_routes.js';
import { appRouter, appAdminRouter } from './routes/app_release_routes.js';

/**
 * Builds the Express application. Kept separate from the server entrypoint
 * so tests can import the app without opening a port.
 */
export function createApp(): Express {
  const env = getEnv();
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1); // correct client IPs behind Render / Vercel proxies

  app.use(helmet());

  const origins = allowedOrigins();
  app.use(
    cors({
      origin: origins === true ? true : origins,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    }),
  );

  app.use(express.json({ limit: '100kb' }));

  // Global rate limit.
  app.use(
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: env.RATE_LIMIT_MAX,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { ok: false, error: { code: 'rate_limited', message: 'Too many requests' } },
    }),
  );

  // Stricter rate limit on auth endpoints.
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: env.AUTH_RATE_LIMIT_MAX,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      ok: false,
      error: { code: 'rate_limited', message: 'Too many auth attempts. Try again later.' },
    },
  });

  // Root landing: a simple JSON status so visiting the backend domain is not a 404.
  app.get('/', (_req, res) => {
    res.json({
      app: 'FFx Axis',
      service: 'Backend API',
      status: 'running',
      message: 'Backend is working properly',
    });
  });

  // Request timing / slow-endpoint monitoring (structured, no secrets).
  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      const ms = Date.now() - start;
      if (ms >= 1000 || res.statusCode >= 500) {
        console.warn(`[req] ${req.method} ${req.path} ${res.statusCode} ${ms}ms`);
      }
    });
    next();
  });

  // Health checks: both /health (plain) and /api/health (original API path).
  const healthHandler = (_req: Request, res: Response): void => {
    res.json({
      ok: true,
      data: {
        status: 'up',
        service: 'ffx-axis-backend',
        time: new Date().toISOString(),
        cache: getCacheStats(),
        firestore: getFirestoreReadStats(),
      },
    });
  };
  app.get('/health', healthHandler);
  app.get('/api/health', healthHandler);

  // Local chat media storage (development fallback when Cloudinary is not configured).
  const uploadsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'uploads');
  app.use(
    '/uploads',
    (_req, res, next) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      next();
    },
    express.static(uploadsDir, { index: false, dotfiles: 'deny' }),
  );

  app.use('/api/auth', authLimiter, authRouter);
  app.use('/api/sensi', sensiRouter);
  app.use('/api/community', communityRouter);
  app.use('/api/admin/community', communityAdminRouter);
  app.use('/api/chats', chatRouter);
  app.use('/api/groups', groupRouter);
  app.use('/api/calls', callRouter);
  app.use('/api/teammates', teammateRouter);
  app.use('/api/admin/chats/groups', groupAdminRouter);
  app.use('/api/admin/chats', chatAdminRouter);
  app.use('/api/support', supportRouter);
  app.use('/api/feed', feedRouter);
  app.use('/api/home', homeRouter);
  app.use('/api/admin/support', supportAdminRouter);
  app.use('/api/admin/esports', esportsAdminRouter);
  app.use('/api/esports', esportsRouter);
  app.use('/api/admin/matches', matchAdminRouter);
  app.use('/api/admin/users', adminUsersRouter);
  app.use('/api/matches', matchRouter);
  app.use('/api/creator-matches', creatorMatchRouter);
  app.use('/api/cron', cronRouter);
  app.use('/api/admin/creator-matches', creatorMatchAdminRouter);
  app.use('/api/app', appRouter);
  app.use('/api/admin/app-releases', appAdminRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api', userRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

/**
 * Vercel Express entry.
 *
 * Vercel auto-detects this file (it is in its recognized entry list `src/app.ts`)
 * and requires a **default export** that is a callable request handler.
 * `createApp()` is invoked lazily on the first request instead of at module load,
 * so importing this module never throws on missing env vars during builds/tests.
 */
let defaultApp: Express | null = null;

const vercelHandler: (req: unknown, res: unknown) => unknown = (req, res) => {
  if (!defaultApp) defaultApp = createApp();
  return (defaultApp as unknown as (request: unknown, response: unknown) => unknown)(req, res);
};

export default vercelHandler;
