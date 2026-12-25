import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { allowedOrigins, getEnv } from './lib/env.js';
import { errorHandler, notFoundHandler } from './lib/errors.js';
import { authRouter } from './routes/auth_routes.js';
import { userRouter } from './routes/user_routes.js';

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
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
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

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      data: { status: 'up', service: 'ffx-axis-backend', time: new Date().toISOString() },
    });
  });

  app.use('/api/auth', authLimiter, authRouter);
  app.use('/api', userRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
