import { unsendMessage } from '#lib/server/messages.ts';
import { getDb } from '#lib/server/db/index.ts';
import { authenticated, noContent, uuidParam } from '#lib/server/http.ts';

/** Unsends my message. */
export const DELETE = authenticated(async (event, viewer) => {
  await unsendMessage(getDb(), viewer, uuidParam(event, 'id'));
  return noContent();
});
