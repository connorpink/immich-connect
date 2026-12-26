import { z } from 'zod';
import { ConversationList, StartConversationRequest } from '#lib/contracts.ts';
import { listConversations, startDirectConversation } from '#lib/server/conversations.ts';
import { getDb } from '#lib/server/db/index.ts';
import { authenticated, readBody, reply } from '#lib/server/http.ts';
import { changeLimiter } from '#lib/server/rate-limit.ts';

/** The chat list. */
export const GET = authenticated(async (_event, viewer) =>
  reply(ConversationList, { conversations: await listConversations(getDb(), viewer) }),
);

/** Opens the direct chat with someone, creating it if needed. Limited per user. */
export const POST = authenticated(async (event, viewer) => {
  changeLimiter.check(viewer.userId);
  const { immichUserId } = await readBody(event, StartConversationRequest);
  const id = await startDirectConversation(getDb(), viewer, immichUserId);
  return reply(z.object({ id: z.uuid() }), { id });
});
