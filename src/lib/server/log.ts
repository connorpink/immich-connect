import { getConfig } from './config.ts';

const levels = { debug: 10, info: 20, warn: 30, error: 40 } as const;
type Level = keyof typeof levels;

const SECRET = /pass|token|secret|key|cookie|authorization|verifier|code|body/i;

/** Drops the value of any field whose name suggests a secret or message content. */
export function redact(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(fields).map(([name, value]) => [name, SECRET.test(name) ? '[redacted]' : value]),
  );
}

/** Writes one JSON line, so log tools can read it. */
function write(level: Level, message: string, fields: Record<string, unknown> = {}) {
  if (levels[level] < levels[getConfig().LOG_LEVEL]) return;
  const line = JSON.stringify({
    time: new Date().toISOString(),
    level,
    message,
    ...redact(fields),
  });
  (level === 'error' ? process.stderr : process.stdout).write(line + '\n');
}

/** Use this instead of console. Never pass message text, tokens or addresses. */
export const log = {
  debug: (message: string, fields?: Record<string, unknown>) => write('debug', message, fields),
  info: (message: string, fields?: Record<string, unknown>) => write('info', message, fields),
  warn: (message: string, fields?: Record<string, unknown>) => write('warn', message, fields),
  error: (message: string, fields?: Record<string, unknown>) => write('error', message, fields),
};

/** A short text for the log. Leaves out the stack and anything attached to the error. */
export const describeError = (error: unknown) =>
  error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error';
