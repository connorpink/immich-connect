import { FaceList } from '#lib/contracts.ts';
import { authenticated, reply } from '#lib/server/http.ts';
import { getImmich } from '#lib/server/immich/index.ts';

export const GET = authenticated(async (_event, viewer) =>
  reply(FaceList, { people: await (await getImmich()).listPeople(viewer.immichToken) }),
);
