#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const PUBLIC_PORT = String(Number(process.env.PORT || 8000) || 8000);
const DATA_DIR = '/app/data';
mkdirSync(DATA_DIR, { recursive: true });

function resolveSecret(name) {
  const val = process.env[name]?.trim();
  if (val && !val.startsWith('replace_with_') && val.length >= 24) {
    return val;
  }
  const fallback = randomBytes(48).toString('base64url');
  // eslint-disable-next-line no-console
  console.warn(
    `[railway-gateway] ${name} not set in Railway Variables; generated ephemeral runtime secret (set ${name} in Railway Variables to persist sessions across restarts).`
  );
  return fallback;
}

const jwtSecret = resolveSecret('JWT_SECRET_KEY');
const roomCodeSecret = resolveSecret('ROOM_CODE_SECRET');
const rawDatabaseUrl = (process.env.DATABASE_URL ?? '').trim();
const hasPostgres =
  rawDatabaseUrl.startsWith('postgres://') || rawDatabaseUrl.startsWith('postgresql://');

const publicDomain = (process.env.RAILWAY_PUBLIC_DOMAIN ?? '')
  .trim()
  .replace(/^https?:\/\//, '')
  .replace(/\/+$/, '');

const corsList = new Set(
  (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean)
);
if (publicDomain) {
  corsList.add(`https://${publicDomain}`);
}
corsList.add(`http://127.0.0.1:${PUBLIC_PORT}`);
corsList.add('http://localhost:5173');
const corsOrigins = Array.from(corsList).join(',');

const backendEnv = {
  ...process.env,
  ENVIRONMENT: process.env.ENVIRONMENT || 'production',
  COOKIE_SECURE: process.env.COOKIE_SECURE || 'true',
  JWT_SECRET_KEY: jwtSecret,
  DATABASE_URL: hasPostgres
    ? rawDatabaseUrl
    : `sqlite+aiosqlite:///${DATA_DIR}/vanguard_railway.db`,
  CORS_ORIGINS: corsOrigins,
  STATIC_DIR: '',
  PYTHONPATH: '/app/backend',
};

const gameServerEnv = {
  ...process.env,
  NODE_ENV: 'production',
  HOST: '127.0.0.1',
  GAME_SERVER_PORT: '2567',
  JWT_SECRET_KEY: jwtSecret,
  ROOM_CODE_SECRET: roomCodeSecret,
  MIGRATIONS_DIR: '/app/game-server/migrations',
  SIM_TICK_RATE_HZ: process.env.SIM_TICK_RATE_HZ || '30',
  SNAPSHOT_RATE_HZ: process.env.SNAPSHOT_RATE_HZ || '20',
  RECONNECT_GRACE_SEC: process.env.RECONNECT_GRACE_SEC || '30',
  CORS_ORIGINS: corsOrigins,
  ...(hasPostgres
    ? { DATABASE_URL: rawDatabaseUrl, USE_LOCAL_PGLITE: 'false' }
    : { USE_LOCAL_PGLITE: 'true', PGLITE_DATA_DIR: `${DATA_DIR}/mp_pgdata` }),
};

const children = [];
let shuttingDown = false;

function shutdownAll(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      child.kill('SIGTERM');
    }
  }
  setTimeout(() => process.exit(exitCode), 1200).unref();
}

function launch(name, cmd, args, cwd, env) {
  const child = spawn(cmd, args, { cwd, env, stdio: 'inherit' });
  child.on('exit', (code, signal) => {
    if (!shuttingDown) {
      // eslint-disable-next-line no-console
      console.error(`[railway-gateway] ${name} exited (code=${code}, signal=${signal})`);
      shutdownAll(code ?? 1);
    }
  });
  children.push(child);
  return child;
}

async function waitForHealth(url, label) {
  for (let i = 0; i < 90; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Retry until ready
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for ${label} healthcheck at ${url}`);
}

async function main() {
  // eslint-disable-next-line no-console
  console.info(
    `[railway-gateway] Booting FastAPI (:8000), Colyseus (:2567, db=${hasPostgres ? 'PostgreSQL' : 'PGlite'}), and Nginx (:${PUBLIC_PORT})`
  );

  launch(
    'backend',
    'uvicorn',
    [
      'app.main:app',
      '--host',
      '127.0.0.1',
      '--port',
      '8000',
      '--proxy-headers',
      '--forwarded-allow-ips=*',
    ],
    '/app/backend',
    backendEnv
  );

  launch(
    'game-server',
    'node',
    ['/app/game-server/dist/game-server/src/index.js'],
    '/app/game-server',
    gameServerEnv
  );

  await Promise.all([
    waitForHealth('http://127.0.0.1:8000/health', 'backend'),
    waitForHealth('http://127.0.0.1:2567/health', 'game-server'),
  ]);

  const templatePath = '/app/railway.nginx.conf.template';
  if (!existsSync(templatePath)) {
    throw new Error(`Missing nginx template: ${templatePath}`);
  }
  const rendered = readFileSync(templatePath, 'utf8').replace(/\$\{PORT\}/g, PUBLIC_PORT);
  writeFileSync('/etc/nginx/conf.d/default.conf', rendered, 'utf8');

  launch('nginx', 'nginx', ['-g', 'daemon off;'], '/app', process.env);
}

process.on('SIGINT', () => shutdownAll(0));
process.on('SIGTERM', () => shutdownAll(0));

void main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('[railway-gateway] Fatal startup failure:', err);
  shutdownAll(1);
});
