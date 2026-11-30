import pino, { type Logger } from 'pino';

export function createStructuredLogger(level = 'info'): Logger {
  return pino({
    level,
    base: { service: 'vanguard-colyseus-server' },
    timestamp: pino.stdTimeFunctions.isoTime,
  });
}
