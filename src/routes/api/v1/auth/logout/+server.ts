import { getDb } from '#lib/server/db/index.ts';
import { authenticated, clearSessionCookie, noContent } from '#lib/server/http.ts';
import { endSession } from '#lib/server/identity.ts';

/** Ends the session here and in Immich. */
export const POST = authenticated(async (event, viewer) => {
  await endSession(getDb(), viewer);
  clearSessionCookie(event);
  return noContent();
});
