// Vercel serverless entrypoint.
// Vercel detects this Express app at api/index.ts and runs the whole app as one
// Vercel Function. Every request (including /api/*) is handled by createApp().
import { createApp } from '../src/app.js';

const app = createApp();

export default app;