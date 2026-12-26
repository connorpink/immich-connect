import { Profile } from '#lib/contracts.ts';
import { authenticated, reply } from '#lib/server/http.ts';
import { getImmich } from '#lib/server/immich/index.ts';

/** My own account, read from Immich each time. */
export const GET = authenticated(async (_event, viewer) => {
  const { name, email } = await (await getImmich()).getMe(viewer.immichToken);
  return reply(Profile, { name, email });
});
