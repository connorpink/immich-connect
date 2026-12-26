import { z } from 'zod';
import { SharedPhotoPage } from '#lib/contracts.ts';
import { getDb } from '#lib/server/db/index.ts';
import { authenticated, readQuery, reply, uuidParam } from '#lib/server/http.ts';
import { listSharedPhotos } from '#lib/server/messages.ts';

const Query = z.object({
  after: z
    .string()
    .regex(/^\d{1,15}\.\d{1,4}$/)
    .optional(),
});

/** Everything shared in a chat, latest message first, page by page. */
export const GET = authenticated(async (event, viewer) => {
  const { after } = readQuery(event, Query);
  return reply(
    SharedPhotoPage,
    await listSharedPhotos(getDb(), viewer, uuidParam(event, 'id'), after),
  );
});
