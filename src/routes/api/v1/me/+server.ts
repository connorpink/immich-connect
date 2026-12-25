import { Me } from '#lib/contracts.ts';
import { authenticated, reply } from '#lib/server/http.ts';

/** The logged-in user. */
export const GET = authenticated(async (_event, viewer) =>
  reply(Me, { id: viewer.userId, name: viewer.name }),
);
