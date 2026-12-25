import { z } from 'zod';
import { ConversationList, StartConversationRequest } from '#lib/contracts.ts';
import { listConversations, startDirectConversation } from '#lib/server/conversations.ts';
import { getDb } from '#lib/server/db/index.ts';
import { authenticated, readBody, reply } from '#lib/server/http.ts';

export const GET = authenticated(async (_event, viewer) =>
  reply(ConversationList, { conversations: await listConversations(getDb(), viewer) }),
);

export const POST = authenticated(async (event, viewer) => {
  const { immichUserId } = await readBody(event, StartConversationRequest);
  const id = await startDirectConversation(getDb(), viewer, immichUserId);
  return reply(z.object({ id: z.uuid() }), { id });
});
