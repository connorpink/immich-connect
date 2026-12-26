import { getDb } from '#lib/server/db/index.ts';
import { authenticated, noContent, uuidParam } from '#lib/server/http.ts';
import { signOutDevice } from '#lib/server/identity.ts';

/** Logs out one of my devices, for example a lost phone. */
export const DELETE = authenticated(async (event, viewer) => {
  await signOutDevice(getDb(), viewer, uuidParam(event, 'id'));
  return noContent();
});
