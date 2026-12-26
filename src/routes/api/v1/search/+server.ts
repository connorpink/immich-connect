import { MessagePage, SearchRequest } from '#lib/contracts.ts';
import { getDb } from '#lib/server/db/index.ts';
import { authenticated, readBody, reply } from '#lib/server/http.ts';
import { searchMessages } from '#lib/server/messages.ts';
import { searchLimiter } from '#lib/server/rate-limit.ts';

/**
 * Finds messages by their text. A POST, because proxies often log addresses, and what someone
 * searches for does not belong there. Limited per user.
 */
export const POST = authenticated(async (event, viewer) => {
  searchLimiter.check(viewer.userId);
  const input = await readBody(event, SearchRequest);
  return reply(MessagePage, await searchMessages(getDb(), viewer, input));
});
