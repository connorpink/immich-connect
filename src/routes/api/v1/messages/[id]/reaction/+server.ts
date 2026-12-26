import { Message, ReactionRequest } from '#lib/contracts.ts';
import { getDb } from '#lib/server/db/index.ts';
import { authenticated, readBody, reply, uuidParam } from '#lib/server/http.ts';
import { react } from '#lib/server/messages.ts';
import { reactionLimiter } from '#lib/server/rate-limit.ts';

/** Sets my reaction to a message. Limited per user. */
export const PUT = authenticated(async (event, viewer) => {
  reactionLimiter.check(viewer.userId);
  const { emoji } = await readBody(event, ReactionRequest);
  return reply(Message, await react(getDb(), viewer, uuidParam(event, 'id'), emoji));
});
