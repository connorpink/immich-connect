import { EditMessageRequest, Message } from '#lib/contracts.ts';
import { editMessage, getMessage, unsendMessage } from '#lib/server/messages.ts';
import { getDb } from '#lib/server/db/index.ts';
import { authenticated, noContent, readBody, reply, uuidParam } from '#lib/server/http.ts';
import { sendLimiter } from '#lib/server/rate-limit.ts';

/** One message, for apps that were told it changed. */
export const GET = authenticated(async (event, viewer) =>
  reply(Message, await getMessage(getDb(), viewer, uuidParam(event, 'id'))),
);

/** Changes the text of my message. Counts towards the same limit as sending. */
export const PATCH = authenticated(async (event, viewer) => {
  sendLimiter.check(viewer.userId);
  const { body } = await readBody(event, EditMessageRequest);
  return reply(Message, await editMessage(getDb(), viewer, uuidParam(event, 'id'), body));
});

/** Unsends my message. */
export const DELETE = authenticated(async (event, viewer) => {
  await unsendMessage(getDb(), viewer, uuidParam(event, 'id'));
  return noContent();
});
