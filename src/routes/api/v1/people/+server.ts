import { PeopleList } from '#lib/contracts.ts';
import { listPeople } from '#lib/server/conversations.ts';
import { authenticated, reply } from '#lib/server/http.ts';

export const GET = authenticated(async (_event, viewer) =>
  reply(PeopleList, { people: await listPeople(viewer) }),
);
