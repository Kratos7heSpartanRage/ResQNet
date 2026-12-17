import { buildApp } from './app.js';
import { startHeartbeatWorker } from './workers/heartbeatWorker.js';

const SHUTDOWN_TIMEOUT_MS = 15_000;

async function main(): Promise<void> {
  const app = await buildApp();
  const stopHeartbeatWorker = startHeartbeatWorker(
    app.pool,
    app.wsGateway.emitToOps,
    app.log,
  );

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ signal }, 'Graceful shutdown initiated');

    const forceTimer = setTimeout(() => {
      app.log.error('Forced shutdown after 15s timeout');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceTimer.unref();

    stopHeartbeatWorker();
    await app.close();
    clearTimeout(forceTimer);
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  process.on('unhandledRejection', (reason) => {
    app.log.error({ err: reason }, 'Unhandled promise rejection');
  });

  process.on('uncaughtException', (err) => {
    app.log.fatal({ err }, 'Uncaught exception');
    void shutdown('uncaughtException');
  });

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
