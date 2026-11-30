import { randomBytes } from 'node:crypto';

export interface GameServerConfig {
  readonly port: number;
  readonly host: string;
  readonly environment: 'development' | 'production' | 'test';
  readonly databaseUrl: string;
  readonly jwtSecretKey: string;
  readonly roomCodeSecret: string;
  readonly corsOrigins: readonly string[];
  readonly tickRateHz: number;
  readonly snapshotRateHz: number;
  readonly reconnectGraceSec: number;
  readonly logLevel: string;
}

const DEFAULT_DEV_JWT_SECRET = randomBytes(32).toString('hex');
const DEFAULT_DEV_ROOM_SECRET = randomBytes(32).toString('hex');

export function loadServerConfig(env: NodeJS.ProcessEnv = process.env): GameServerConfig {
  const environment =
    env.NODE_ENV === 'production'
      ? 'production'
      : env.NODE_ENV === 'test'
        ? 'test'
        : 'development';

  const rawPort = env.GAME_SERVER_PORT ?? env.PORT;
  const parsedPort = rawPort !== undefined && rawPort.trim() !== '' ? Number(rawPort) : 2567;
  const port = Number.isInteger(parsedPort) && parsedPort >= 0 ? parsedPort : 2567;
  const host = env.HOST?.trim() || '0.0.0.0';
  const databaseUrl =
    env.DATABASE_URL?.trim() || 'postgresql://vanguard:vanguard_dev_change_me@localhost:5432/vanguard_fps';

  const jwtSecretKey = env.JWT_SECRET_KEY?.trim() || DEFAULT_DEV_JWT_SECRET;
  const roomCodeSecret = env.ROOM_CODE_SECRET?.trim() || env.JWT_SECRET_KEY?.trim() || DEFAULT_DEV_ROOM_SECRET;

  const corsRaw = env.CORS_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:8080';
  const corsOrigins = corsRaw
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter((o) => o.length > 0);

  if (env.RAILWAY_PUBLIC_DOMAIN) {
    const cleanDomain = env.RAILWAY_PUBLIC_DOMAIN.trim()
      .replace(/^https?:\/\//, '')
      .replace(/\/+$/, '');
    if (cleanDomain) {
      corsOrigins.push(`https://${cleanDomain}`);
    }
  }

  const tickRateHz = Math.min(60, Math.max(20, Number(env.SIM_TICK_RATE_HZ ?? 30) || 30));
  const snapshotRateHz = Math.min(30, Math.max(10, Number(env.SNAPSHOT_RATE_HZ ?? 20) || 20));
  const reconnectGraceSec = Math.min(120, Math.max(5, Number(env.RECONNECT_GRACE_SEC ?? 30) || 30));

  return {
    port,
    host,
    environment,
    databaseUrl,
    jwtSecretKey,
    roomCodeSecret,
    corsOrigins,
    tickRateHz,
    snapshotRateHz,
    reconnectGraceSec,
    logLevel: env.LOG_LEVEL?.trim() || (environment === 'test' ? 'silent' : 'info'),
  };
}
