// Vercel serverless entrypoint.
// Vercel routes every request under /api/* to this function.
import { createApp } from '../src/app.js';

const app = createApp();

export default app;
