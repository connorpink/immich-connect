import type { RequestEvent } from '@sveltejs/kit';
import { getDb } from './db/index.ts';
import { describeDevice } from './device.ts';
import { setSessionCookie } from './http.ts';
import { createSession, endExpiredSessions } from './identity.ts';
import type { ImmichSession } from './immich/index.ts';
import { describeError, log } from './log.ts';
import { finishRevocations, recheckSharedPhotos } from './media.ts';

/**
 * The last step of both ways to log in: creates the session and sets the cookie. Then catches up on
 * work that had to wait for this user's Immich session.
 */
export async function completeLogin(event: RequestEvent, session: ImmichSession) {
  const db = getDb();
  const { cookie, expiresAt, userId } = await createSession(
    db,
    session,
    describeDevice(event.request.headers.get('user-agent')),
  );
  setSessionCookie(event, cookie, expiresAt);
  // Login does not wait for any of this.
  void (async () => {
    await finishRevocations(db, userId, session.token);
    await recheckSharedPhotos(db, userId);
    // Last, because it is about others and must not delay what this person took back.
    await endExpiredSessions(db);
  })().catch((error) => log.warn('login follow-up failed', { reason: describeError(error) }));
  return { id: userId, name: session.user.name };
}
