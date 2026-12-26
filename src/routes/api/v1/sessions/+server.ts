import { DeviceList } from '#lib/contracts.ts';
import { getDb } from '#lib/server/db/index.ts';
import { authenticated, reply } from '#lib/server/http.ts';
import { listDevices } from '#lib/server/identity.ts';

/** Where I am logged in. */
export const GET = authenticated(async (_event, viewer) =>
  reply(DeviceList, { devices: await listDevices(getDb(), viewer) }),
);
