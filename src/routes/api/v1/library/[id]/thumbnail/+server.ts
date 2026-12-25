import { notFound } from '#lib/server/errors.ts';
import { authenticated, relayFile, uuidParam } from '#lib/server/http.ts';
import { getImmich, ImmichError } from '#lib/server/immich/index.ts';

/** For the photo picker. Uses the viewer's own session, so Immich decides what they may see. */
export const GET = authenticated(async (event, viewer) => {
  try {
    const credential = { type: 'session', token: viewer.immichToken } as const;
    const immich = await getImmich();
    return relayFile(await immich.openMedia(credential, uuidParam(event, 'id'), 'thumbnail'));
  } catch (error) {
    if (error instanceof ImmichError && error.reason === 'rejected') throw notFound('Photo');
    throw error;
  }
});
