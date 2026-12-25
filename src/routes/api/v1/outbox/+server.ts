import { Outbox } from '#lib/contracts.ts';
import { getDb } from '#lib/server/db/index.ts';
import { authenticated, reply } from '#lib/server/http.ts';
import { readOutbox, setUpOutbox } from '#lib/server/outbox.ts';

/** Photos collected in the Immich app. */
export const GET = authenticated(async (_event, viewer) =>
  reply(Outbox, await readOutbox(getDb(), viewer)),
);

/** Turns collecting on by creating the album. */
export const POST = authenticated(async (_event, viewer) =>
  reply(Outbox, await setUpOutbox(getDb(), viewer)),
);
