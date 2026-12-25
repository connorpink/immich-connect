import type { RequestEvent } from '@sveltejs/kit';
import { getDb } from './db/index.ts';
import { setSessionCookie } from './http.ts';
import { createSession } from './identity.ts';
import type { ImmichSession } from './immich/index.ts';
import { describeError, log } from './log.ts';
import { finishRevocations, recheckSharedPhotos } from './media.ts';

export async function completeLogin(event: RequestEvent, session: ImmichSession) {
  const db = getDb();
  const { cookie, expiresAt, userId } = await createSession(db, session);
  setSessionCookie(event, cookie, expiresAt);
  // Work that needed this user's Immich session. Login does not wait for it.
  void (async () => {
    await finishRevocations(db, userId, session.token);
    await recheckSharedPhotos(db, userId);
  })().catch((error) => log.warn('login follow-up failed', { reason: describeError(error) }));
  return { id: userId, name: session.user.name };
}
