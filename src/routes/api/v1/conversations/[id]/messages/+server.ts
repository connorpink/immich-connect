import { z } from 'zod';
import { MAX_MESSAGE_PAGE, Message, MessagePage, SendMessageRequest } from '#lib/contracts.ts';
import { listMessages, sendMessage } from '#lib/server/messages.ts';
import { getDb } from '#lib/server/db/index.ts';
import { authenticated, readBody, readQuery, reply, uuidParam } from '#lib/server/http.ts';
import { sendLimiter } from '#lib/server/rate-limit.ts';

const Query = z.object({
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(MAX_MESSAGE_PAGE).optional(),
});

/** One page of messages. */
export const GET = authenticated(async (event, viewer) => {
  const { before, limit } = readQuery(event, Query);
  return reply(
    MessagePage,
    await listMessages(getDb(), viewer, uuidParam(event, 'id'), before, limit),
  );
});

/** Sends a message. Limited per user. */
export const POST = authenticated(async (event, viewer) => {
  sendLimiter.check(viewer.userId);
  const id = uuidParam(event, 'id');
  const input = await readBody(event, SendMessageRequest);
  return reply(Message, await sendMessage(getDb(), viewer, id, input), 201);
});
