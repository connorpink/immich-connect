import { MuteRequest } from '#lib/contracts.ts';
import { setMuted } from '#lib/server/conversations.ts';
import { getDb } from '#lib/server/db/index.ts';
import { authenticated, noContent, readBody, uuidParam } from '#lib/server/http.ts';

/** Turns notifications about this chat off or on for the viewer. */
export const PUT = authenticated(async (event, viewer) => {
  const { muted } = await readBody(event, MuteRequest);
  await setMuted(getDb(), viewer, uuidParam(event, 'id'), muted);
  return noContent();
});
