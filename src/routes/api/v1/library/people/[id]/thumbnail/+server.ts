import { notFound } from '#lib/server/errors.ts';
import { authenticated, relayFile, uuidParam } from '#lib/server/http.ts';
import { getImmich, ImmichError } from '#lib/server/immich/index.ts';

/** The face of a recognized person. */
export const GET = authenticated(async (event, viewer) => {
  try {
    const immich = await getImmich();
    return relayFile(await immich.openPersonThumbnail(viewer.immichToken, uuidParam(event, 'id')));
  } catch (error) {
    if (error instanceof ImmichError && error.reason === 'rejected') throw notFound('Person');
    throw error;
  }
});
