import { mayViewPerson } from '#lib/server/people.ts';
import { getDb } from '#lib/server/db/index.ts';
import { notFound } from '#lib/server/errors.ts';
import { authenticated, relayFile, uuidParam } from '#lib/server/http.ts';
import { getImmich, ImmichError } from '#lib/server/immich/index.ts';

/** A profile picture, only for people the viewer can find or already talks to. */
export const GET = authenticated(async (event, viewer) => {
  const id = uuidParam(event, 'id');
  if (!(await mayViewPerson(getDb(), viewer, id))) throw notFound('Picture');
  try {
    return relayFile(await (await getImmich()).openAvatar(viewer.immichToken, id));
  } catch (error) {
    // No picture is normal, so it is not an error. The app then shows the first letter instead.
    if (error instanceof ImmichError && error.reason === 'rejected')
      return new Response(null, {
        status: 204,
        headers: { 'cache-control': 'private, max-age=300' },
      });
    throw error;
  }
});
