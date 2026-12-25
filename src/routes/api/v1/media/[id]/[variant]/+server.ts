import { z } from 'zod';
import { getDb } from '#lib/server/db/index.ts';
import { notFound } from '#lib/server/errors.ts';
import { authenticated, relayFile, uuidParam } from '#lib/server/http.ts';
import { openMessagePhoto } from '#lib/server/media.ts';

const Variant = z.enum(['thumbnail', 'preview', 'video']);

/** Streams a photo or video from a message. `id` is Connect's own; Immich IDs do not work here. */
export const GET = authenticated(async (event, viewer) => {
  const variant = Variant.safeParse(event.params.variant);
  if (!variant.success) throw notFound('Photo');
  const id = uuidParam(event, 'id');
  const range = event.request.headers.get('range');
  return relayFile(await openMessagePhoto(getDb(), viewer, id, variant.data, range));
});
