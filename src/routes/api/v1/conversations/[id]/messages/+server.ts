import { z } from 'zod';
import { Message, MessagePage, SendMessageRequest } from '#lib/contracts.ts';
import { listMessages, sendMessage } from '#lib/server/messages.ts';
import { getDb } from '#lib/server/db/index.ts';
import { authenticated, readBody, readQuery, reply, uuidParam } from '#lib/server/http.ts';
import { sendLimiter } from '#lib/server/rate-limit.ts';

const Query = z.object({ before: z.coerce.number().int().positive().optional() });

/** One page of messages. */
export const GET = authenticated(async (event, viewer) => {
  const { before } = readQuery(event, Query);
  return reply(MessagePage, await listMessages(getDb(), viewer, uuidParam(event, 'id'), before));
});

/** Sends a message. Limited per user. */
export const POST = authenticated(async (event, viewer) => {
  sendLimiter.check(viewer.userId);
  const id = uuidParam(event, 'id');
  const input = await readBody(event, SendMessageRequest);
  return reply(Message, await sendMessage(getDb(), viewer, id, input), 201);
});
