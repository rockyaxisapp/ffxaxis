import { createApp } from './app.js';
import { getEnv } from './lib/env.js';
import { attachChatGateway } from './realtime/chat_gateway.js';
const env = getEnv();
const app = createApp();
const server = app.listen(env.PORT, () => {
    console.log(`FFx Axis backend listening on http://localhost:${env.PORT}`);
});
attachChatGateway(server);
function shutdown(signal) {
    console.log(`\n${signal} received — shutting down`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
//# sourceMappingURL=index.js.map