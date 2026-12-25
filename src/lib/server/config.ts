/** Settings from environment variables. They are explained for users in the README. */

import { z } from 'zod';

const httpUrl = z.url({ protocol: /^https?$/ }).transform((value) => value.replace(/\/+$/, ''));

const schema = z.object({
  ORIGIN: httpUrl.describe('Public address of Connect, exactly as typed in the browser'),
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

/** Read lazily so building the app needs no secrets. Never prints the values themselves. */
export function getConfig(): Config {
  if (!cached) {
    const result = schema.safeParse(process.env);
    if (!result.success) {
      const problems = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
      throw new Error(`Invalid configuration:\n${problems.join('\n')}`);
    }
    cached = result.data;
  }
  return cached;
}
