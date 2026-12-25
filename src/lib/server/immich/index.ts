/** Picks the adapter that fits the running Immich. The rest of the app imports only this file. */

import { z } from 'zod';
import { getConfig } from '../config.ts';
import { ImmichError, type ImmichGateway } from './gateway.ts';
import { createV4Gateway } from './v4/index.ts';

export * from './gateway.ts';

const adapters: Record<number, (immichUrl: string) => ImmichGateway> = { 4: createV4Gateway };

const versionSchema = z.object({ major: z.number(), minor: z.number(), patch: z.number() });
/** What GET /server/version answers. */
export type ImmichVersion = z.infer<typeof versionSchema>;

/** The one call made before an adapter is chosen. It has been stable since Immich v1. */
export async function readVersion(immichUrl: string): Promise<ImmichVersion> {
  let body: unknown;
  try {
    const response = await fetch(`${immichUrl}/api/server/version`, {
      signal: AbortSignal.timeout(5_000),
    });
    body = await response.json();
  } catch {
    throw new ImmichError('unavailable', 'could not reach Immich');
  }
  const version = versionSchema.safeParse(body);
  if (!version.success) throw new ImmichError('unavailable', 'could not read the Immich version');
  return version.data;
}

/** Refuses versions Connect does not know, instead of guessing how they behave. */
export function selectAdapter(immichUrl: string, version: ImmichVersion): ImmichGateway {
  const create = adapters[version.major];
  if (!create) {
    const supported = Object.keys(adapters).map((major) => `v${major}`);
    throw new ImmichError(
      'unavailable',
      `Immich v${version.major}.${version.minor}.${version.patch} is not supported (supported: ${supported.join(', ')})`,
    );
  }
  return create(immichUrl);
}

const RECHECK_MS = 60_000;
let current: { gateway: ImmichGateway; major: number; checkedAt: number } | undefined;

/** Re-reads the version every minute, so upgrading Immich does not need a Connect restart. */
export async function getImmich(): Promise<ImmichGateway> {
  if (current && Date.now() - current.checkedAt < RECHECK_MS) return current.gateway;
  const { IMMICH_URL } = getConfig();
  const version = await readVersion(IMMICH_URL);
  if (current?.major === version.major) current.checkedAt = Date.now();
  else
    current = {
      gateway: selectAdapter(IMMICH_URL, version),
      major: version.major,
      checkedAt: Date.now(),
    };
  return current.gateway;
}
