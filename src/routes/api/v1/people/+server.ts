import { PeopleList } from '#lib/contracts.ts';
import { listPeople } from '#lib/server/people.ts';
import { authenticated, reply } from '#lib/server/http.ts';

/** Everyone I can write to, as far as Immich lets me see them. */
export const GET = authenticated(async (_event, viewer) =>
  reply(PeopleList, { people: await listPeople(viewer) }),
);
