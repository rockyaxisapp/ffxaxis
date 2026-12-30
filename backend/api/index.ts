// Vercel serverless entrypoint (kept as an alternative/fallback entry).
// `src/app.ts` is also detected by Vercel's Express framework detection and now
// exposes a default handler; this file simply re-exports that same handler.
export { default } from '../src/app.js';