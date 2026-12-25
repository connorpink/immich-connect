import { z } from 'zod';
import { MessagePhotoPage } from '#lib/contracts.ts';
import { listMessagePhotos } from '#lib/server/conversations.ts';
import { getDb } from '#lib/server/db/index.ts';
import { authenticated, readQuery, reply, uuidParam } from '#lib/server/http.ts';

const Query = z.object({ after: z.coerce.number().int().min(0).optional() });

export const GET = authenticated(async (event, viewer) => {
  const { after } = readQuery(event, Query);
  return reply(
    MessagePhotoPage,
    await listMessagePhotos(getDb(), viewer, uuidParam(event, 'id'), after),
  );
});
