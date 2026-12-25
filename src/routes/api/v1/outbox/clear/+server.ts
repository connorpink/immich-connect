import { ClearOutboxRequest } from '#lib/contracts.ts';
import { getDb } from '#lib/server/db/index.ts';
import { authenticated, noContent, readBody } from '#lib/server/http.ts';
import { removeFromOutbox } from '#lib/server/outbox.ts';

export const POST = authenticated(async (event, viewer) => {
  const { assetIds } = await readBody(event, ClearOutboxRequest);
  await removeFromOutbox(getDb(), viewer, assetIds);
  return noContent();
});
