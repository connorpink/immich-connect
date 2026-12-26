import { Created, CreateGroupRequest } from '#lib/contracts.ts';
import { getDb } from '#lib/server/db/index.ts';
import { createGroup } from '#lib/server/groups.ts';
import { authenticated, readBody, reply } from '#lib/server/http.ts';
import { changeLimiter } from '#lib/server/rate-limit.ts';

/** Creates a group. Limited per user. */
export const POST = authenticated(async (event, viewer) => {
  changeLimiter.check(viewer.userId);
  const input = await readBody(event, CreateGroupRequest);
  return reply(Created, { id: await createGroup(getDb(), viewer, input) }, 201);
});
