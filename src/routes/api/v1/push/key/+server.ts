import { PushKey } from '#lib/contracts.ts';
import { getDb } from '#lib/server/db/index.ts';
import { authenticated, reply } from '#lib/server/http.ts';
import { getPushKeys } from '#lib/server/push.ts';

/** The public key a browser needs to register for notifications. */
export const GET = authenticated(async () =>
  reply(PushKey, { publicKey: (await getPushKeys(getDb())).publicKey }),
);
