import { REDACTED, buildApp } from './app.ts';
import { type Config, ConfigError, loadConfig } from './config.ts';
import { createDb } from './db.ts';
import { runWorker } from './webhooks/worker.ts';

/** A setting that is missing or wrong stops the start with one line that names it, not a stack trace. */
function configOrExit(): Config {
  try {
    return loadConfig(process.env);
  } catch (e) {
    if (!(e instanceof ConfigError)) throw e;
    console.error(e.message);
    process.exit(1);
  }
}

const config = configOrExit();
const db = createDb(config.databaseUrl);
const app = await buildApp({ config, db, logger: { level: config.logLevel, redact: REDACTED } });

const stopWorker = new AbortController();
const worker = config.worker ? runWorker(db, app.log.child({ worker: 'webhooks' }), stopWorker.signal) : Promise.resolve();

// Finish the requests and the delivery in flight, then let go of the database.
let closing = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (closing) return;
    closing = true;
    app.log.info({ signal }, 'shutting down');
    stopWorker.abort();
    Promise.all([app.close(), worker])
      .then(() => db.$disconnect())
      .then(
        () => process.exit(0),
        (error: unknown) => {
          app.log.error({ err: error }, 'shutdown failed');
          process.exit(1);
        },
      );
  });
}

await app.listen({ host: config.host, port: config.port });
