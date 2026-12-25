import { PushSubscriptionRequest } from '#lib/contracts.ts';
import { getDb } from '#lib/server/db/index.ts';
import { authenticated, noContent, readBody } from '#lib/server/http.ts';
import { subscribeDevice, unsubscribeDevice } from '#lib/server/push.ts';

/** Registers this browser for notifications. Safe to repeat; the latest registration counts. */
export const PUT = authenticated(async (event, viewer) => {
  await subscribeDevice(getDb(), viewer, await readBody(event, PushSubscriptionRequest));
  return noContent();
});

/** Stops notifications to this browser. */
export const DELETE = authenticated(async (_event, viewer) => {
  await unsubscribeDevice(getDb(), viewer);
  return noContent();
});
