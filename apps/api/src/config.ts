/** How the server is set up, all from environment variables, checked once at start. */
export interface Config {
  databaseUrl: string;
  /** The GitHub App's webhook secret, which signs every delivery. */
  webhookSecret: string;
  /** Whether this process also works through the webhook queue. Any number of processes may. */
  worker: boolean;
  host: string;
  port: number;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
}

export class ConfigError extends Error {}

/** A short secret could be guessed from signed deliveries. */
const MIN_SECRET = 16;
const LOG_LEVELS: readonly Config['logLevel'][] = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'];

/** Every problem at once, so that one start is enough to see them all. */
export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const problems: string[] = [];
  const need = (name: string): string => {
    const value = env[name]?.trim();
    if (!value) problems.push(`${name} is not set`);
    return value ?? '';
  };

  const databaseUrl = need('DATABASE_URL');
  const webhookSecret = need('PUSHFUSE_WEBHOOK_SECRET');
  if (webhookSecret && webhookSecret.length < MIN_SECRET) problems.push(`PUSHFUSE_WEBHOOK_SECRET should be at least ${MIN_SECRET} characters`);
  const worker = env.PUSHFUSE_WORKER?.trim() || 'on';
  if (worker !== 'on' && worker !== 'off') problems.push(`PUSHFUSE_WORKER should be "on" or "off", not "${worker}"`);
  const port = Number(env.PORT?.trim() || 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) problems.push(`PORT should be a port number, not "${env.PORT}"`);
  const logLevel = (env.LOG_LEVEL?.trim() || 'info') as Config['logLevel'];
  if (!LOG_LEVELS.includes(logLevel)) problems.push(`LOG_LEVEL should be one of ${LOG_LEVELS.join(', ')}, not "${env.LOG_LEVEL}"`);

  if (problems.length) throw new ConfigError(`The server cannot start: ${problems.join('; ')}.`);
  return { databaseUrl, webhookSecret, worker: worker === 'on', host: env.HOST?.trim() || '0.0.0.0', port, logLevel };
}
