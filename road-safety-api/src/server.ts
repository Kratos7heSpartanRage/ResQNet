import { buildApp } from './app.js';
import { startHeartbeatWorker } from './workers/heartbeatWorker.js';

async function main(): Promise<void> {
  const app = await buildApp();
  const stopHeartbeatWorker = startHeartbeatWorker(
    app.pool,
    app.wsGateway.emitToOps,
  );

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ signal }, 'Graceful shutdown initiated');
    stopHeartbeatWorker();
    await app.close();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({
    port: app.env.PORT,
    host: app.env.HOST,
  });

  app.log.info(`Server listening on ${app.env.HOST}:${app.env.PORT}`);
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
