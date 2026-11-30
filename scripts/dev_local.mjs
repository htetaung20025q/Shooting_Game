#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const BACKEND_DIR = path.join(ROOT_DIR, 'backend');
const GAME_SERVER_DIR = path.join(ROOT_DIR, 'game-server');
const FRONTEND_DIR = path.join(ROOT_DIR, 'frontend');
const SECRETS_FILE = path.join(ROOT_DIR, '.local_dev.secrets.json');

function parseDotEnvFile(filePath) {
  const result = {};
  if (!existsSync(filePath)) return result;
  const raw = readFileSync(filePath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
    result[key] = val;
  }
  return result;
}

function loadOrCreateLocalSecrets(envFromFile) {
  const isPlaceholder = (v) =>
    !v || v.startsWith('replace_with_') || v.length < 24;

  let persisted = {};
  if (existsSync(SECRETS_FILE)) {
    try {
      persisted = JSON.parse(readFileSync(SECRETS_FILE, 'utf8'));
    } catch {
      persisted = {};
    }
  }

  const jwtSecret =
    !isPlaceholder(process.env.JWT_SECRET_KEY)
      ? process.env.JWT_SECRET_KEY
      : !isPlaceholder(envFromFile.JWT_SECRET_KEY)
        ? envFromFile.JWT_SECRET_KEY
        : typeof persisted.JWT_SECRET_KEY === 'string' && persisted.JWT_SECRET_KEY.length >= 24
          ? persisted.JWT_SECRET_KEY
          : randomBytes(48).toString('base64url');

  const roomSecret =
    !isPlaceholder(process.env.ROOM_CODE_SECRET)
      ? process.env.ROOM_CODE_SECRET
      : !isPlaceholder(envFromFile.ROOM_CODE_SECRET)
        ? envFromFile.ROOM_CODE_SECRET
        : typeof persisted.ROOM_CODE_SECRET === 'string' && persisted.ROOM_CODE_SECRET.length >= 24
          ? persisted.ROOM_CODE_SECRET
          : randomBytes(48).toString('base64url');

  if (persisted.JWT_SECRET_KEY !== jwtSecret || persisted.ROOM_CODE_SECRET !== roomSecret) {
    writeFileSync(
      SECRETS_FILE,
      JSON.stringify({ JWT_SECRET_KEY: jwtSecret, ROOM_CODE_SECRET: roomSecret }, null, 2),
      { mode: 0o600 }
    );
  }

  return { jwtSecret, roomSecret };
}

function resolveUvicornCommand() {
  const venvUvicorn = path.join(BACKEND_DIR, '.venv', 'bin', 'uvicorn');
  if (existsSync(venvUvicorn)) {
    return { cmd: venvUvicorn, prefixArgs: [] };
  }
  const venvPython = path.join(BACKEND_DIR, '.venv', 'bin', 'python3');
  if (existsSync(venvPython)) {
    return { cmd: venvPython, prefixArgs: ['-m', 'uvicorn'] };
  }
  return { cmd: 'python3', prefixArgs: ['-m', 'uvicorn'] };
}

function prefixStream(stream, tag, writer) {
  let buffered = '';
  stream.on('data', (chunk) => {
    buffered += chunk.toString('utf8');
    const lines = buffered.split(/\r?\n/);
    buffered = lines.pop() ?? '';
    for (const line of lines) {
      writer(`[${tag}] ${line}\n`);
    }
  });
  stream.on('end', () => {
    if (buffered.length > 0) {
      writer(`[${tag}] ${buffered}\n`);
    }
  });
}

const envFile = parseDotEnvFile(path.join(ROOT_DIR, '.env'));
const { jwtSecret, roomSecret } = loadOrCreateLocalSecrets(envFile);
const corsOrigins =
  process.env.CORS_ORIGINS ||
  'http://localhost:5173,http://127.0.0.1:5173';

const uvicorn = resolveUvicornCommand();
const sqlitePath = path.join(ROOT_DIR, 'vanguard_dev.db').replace(/\\/g, '/');
const pgliteDir = path.join(ROOT_DIR, '.local_mp_pgdata');

const services = [
  {
    name: 'backend',
    cwd: BACKEND_DIR,
    cmd: uvicorn.cmd,
    args: [...uvicorn.prefixArgs, 'app.main:app', '--host', '127.0.0.1', '--port', '8000'],
    env: {
      ...process.env,
      ENVIRONMENT: 'development',
      COOKIE_SECURE: 'false',
      DATABASE_URL: `sqlite+aiosqlite:///${sqlitePath}`,
      JWT_SECRET_KEY: jwtSecret,
      CORS_ORIGINS: corsOrigins,
      PYTHONPATH: BACKEND_DIR,
    },
  },
  {
    name: 'game-server',
    cwd: GAME_SERVER_DIR,
    cmd: 'node',
    args: ['--import', 'tsx', 'src/index.ts'],
    env: {
      ...process.env,
      NODE_ENV: 'development',
      GAME_SERVER_PORT: '2567',
      HOST: '0.0.0.0',
      USE_LOCAL_PGLITE: 'true',
      PGLITE_DATA_DIR: pgliteDir,
      JWT_SECRET_KEY: jwtSecret,
      ROOM_CODE_SECRET: roomSecret,
      SIM_TICK_RATE_HZ: envFile.SIM_TICK_RATE_HZ || '30',
      SNAPSHOT_RATE_HZ: envFile.SNAPSHOT_RATE_HZ || '20',
      RECONNECT_GRACE_SEC: envFile.RECONNECT_GRACE_SEC || '30',
      CORS_ORIGINS: corsOrigins,
    },
  },
  {
    name: 'frontend',
    cwd: FRONTEND_DIR,
    cmd: 'npm',
    args: ['run', 'dev'],
    env: {
      ...process.env,
    },
  },
];

// eslint-disable-next-line no-console
console.info(
  'Starting Vanguard Sector Zero local multiplayer stack (backend :8000, game-server :2567 w/ PGlite, frontend :5173)...'
);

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
  setTimeout(() => process.exit(exitCode), 800).unref();
}

for (const svc of services) {
  const child = spawn(svc.cmd, svc.args, {
    cwd: svc.cwd,
    env: svc.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  prefixStream(child.stdout, svc.name, (txt) => process.stdout.write(txt));
  prefixStream(child.stderr, svc.name, (txt) => process.stderr.write(txt));
  child.on('exit', (code, signal) => {
    if (!shuttingDown) {
      // eslint-disable-next-line no-console
      console.error(`[${svc.name}] exited unexpectedly (code=${code}, signal=${signal})`);
      shutdownAll(code ?? 1);
    }
  });
  children.push(child);
}

process.on('SIGINT', () => shutdownAll(0));
process.on('SIGTERM', () => shutdownAll(0));
