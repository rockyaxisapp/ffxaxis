import { createApp } from './app.js';
import { getEnv } from './lib/env.js';
import { attachChatGateway } from './realtime/chat_gateway.js';
import { processScheduledMatchTransitions } from './services/match_service.js';
import { processDueCredentialReleases, processUpcomingMatchReminders } from './services/match_registration_service.js';
import { runDataCleanup } from './services/data_cleanup.js';

const env = getEnv();
const app = createApp();

const server = app.listen(env.PORT, () => {
  console.log(`FFx Axis backend listening on http://localhost:${env.PORT}`);
});

attachChatGateway(server);

// Match Management Engine scheduled work: credential release schedule and
// conservative automatic expiry of stale scheduled matches (runs every minute).
const matchMaintenance = setInterval(() => {
  void processDueCredentialReleases().catch((err) => console.warn('[match maintenance] credentials', err));
  void processScheduledMatchTransitions().catch((err) => console.warn('[match maintenance] expire', err));
  void processUpcomingMatchReminders().catch((err) => console.warn('[match maintenance] reminders', err));
}, 60_000);
matchMaintenance.unref();

// Backend data cleanup (replaces Firestore TTL, which needs the Blaze plan):
// every 10 minutes, delete expired sessions + teammate requests and mark stale
// team invitations as expired.
const dataCleanup = setInterval(() => {
  void runDataCleanup().catch((err) => console.warn('[data cleanup] failed', err));
}, 10 * 60_000);
dataCleanup.unref();

function shutdown(signal: string): void {
  console.log(`\n${signal} received — shutting down`);
  clearInterval(matchMaintenance);
  clearInterval(dataCleanup);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
