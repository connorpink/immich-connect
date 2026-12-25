import { PeopleList } from '#lib/contracts.ts';
import { authenticated, reply } from '#lib/server/http.ts';
import { getImmich } from '#lib/server/immich/index.ts';

/** People whose whole timeline I may see in Immich. */
export const GET = authenticated(async (_event, viewer) =>
  reply(PeopleList, { people: await (await getImmich()).listPartners(viewer.immichToken) }),
);
