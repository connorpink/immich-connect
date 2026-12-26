import { Message } from '#lib/contracts.ts';
import { getMessage, unsendMessage } from '#lib/server/messages.ts';
import { getDb } from '#lib/server/db/index.ts';
import { authenticated, noContent, reply, uuidParam } from '#lib/server/http.ts';

/** One message, for apps that were told it changed. */
export const GET = authenticated(async (event, viewer) =>
  reply(Message, await getMessage(getDb(), viewer, uuidParam(event, 'id'))),
);

/** Unsends my message. */
export const DELETE = authenticated(async (event, viewer) => {
  await unsendMessage(getDb(), viewer, uuidParam(event, 'id'));
  return noContent();
});
