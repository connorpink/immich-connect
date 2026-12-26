/** Settings from environment variables. They are explained for users in the README. */

import { z } from 'zod';

const httpUrl = z.url({ protocol: /^https?$/ }).transform((value) => value.replace(/\/+$/, ''));

/**
 * Browsers send their Origin header in one fixed form: lower case, without the usual port. Every
 * write is compared with it, so the setting is brought into the same form. A path could never match.
 */
const origin = z
  .url({ protocol: /^https?$/ })
  .refine((value) => {
    if (!URL.canParse(value)) return false;
    const { pathname, search, hash, username, password } = new URL(value);
    return pathname === '/' && !(search || hash || username || password);
  }, 'must be an address without a path, such as https://connect.example.com')
  .transform((value) => new URL(value).origin);

const schema = z.object({
  ORIGIN: origin.describe('Public address of Connect, as typed in the browser'),
  IMMICH_URL: httpUrl.describe(
    'Address of Immich as reached from the Connect server, without /api',
  ),
  DATABASE_URL: z.string().min(1),
  CONNECT_ENCRYPTION_KEY: z
    .string()
    .transform((value) => Buffer.from(value, 'base64'))
    .refine((key) => key.length === 32, 'must be 32 random bytes, base64 encoded'),
  LOGIN_ATTEMPTS_PER_MINUTE: z.coerce.number().int().positive().default(10),
  PASSWORD_LOGIN: z.stringbool().default(true),
  PUSH_HOSTS: z
    .string()
    .default('push.apple.com,fcm.googleapis.com,push.services.mozilla.com,notify.windows.com')
    .transform((value) => value.split(',').map((host) => host.trim().toLowerCase()))
    .transform((hosts) => hosts.filter(Boolean)),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
});

/** The settings after checking, with defaults filled in. */
export type Config = z.infer<typeof schema>;

let cached: Config | undefined;

/**
 * Checks settings and fills in defaults. An empty value counts as not set, because that is what
 * Compose passes on for a line left empty in `.env`. Never prints the values themselves.
 */
export function readConfig(env: Record<string, string | undefined>): Config {
  const given = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ''));
  const result = schema.safeParse(given);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${problems.join('\n')}`);
  }
  return result.data;
}

/** The settings of this process. Read lazily, so building the app needs no secrets. */
export function getConfig(): Config {
  return (cached ??= readConfig(process.env));
}
