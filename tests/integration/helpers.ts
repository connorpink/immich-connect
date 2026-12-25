import * as sdk from '@immich/sdk';
import { selectAdapter, type ImmichSession } from '../../src/lib/server/immich/index.ts';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Run through scripts/stack.sh test.`);
  return value;
}

export const immichUrl = required('IMMICH_URL');
export const password = required('TEST_PASSWORD');
if (new URL(immichUrl).port !== '12283')
  throw new Error('Tests only run on the development stack.');

export const gateway = selectAdapter(immichUrl, { major: 4, minor: 0, patch: 1 });
export const logIn = (name: string) => gateway.loginWithPassword(`${name}@example.test`, password);

/** Direct SDK access, for test setup that Connect itself never does. */
export const raw = (token: string) => ({
  baseUrl: `${immichUrl}/api`,
  headers: { authorization: `Bearer ${token}` },
});
export { sdk };

export const myAssets = (session: ImmichSession, limit: number, cursor?: string) =>
  gateway.listMyAssets(session.token, { ownerId: session.user.id, limit, cursor });

/** Uploads a throwaway photo, so tests can lock or trash it without touching the seeded ones. */
export async function uploadCopy(
  session: ImmichSession,
  uploader: ImmichSession = session,
): Promise<string> {
  const source = await myAssets(session, 100);
  // The oldest one is always a seeded photo, never another test's upload.
  const image = source.assets.findLast((asset) => asset.kind === 'image');
  if (!image) throw new Error('Run scripts/stack.sh seed first.');
  const original = await gateway.openMedia(
    { type: 'session', token: session.token },
    image.id,
    'preview',
  );
  // Trailing bytes give the file a new checksum, so Immich does not treat it as a duplicate.
  const data = new Blob([await original.arrayBuffer(), crypto.randomUUID()]);
  const now = new Date().toISOString();
  const { id } = await sdk.uploadAsset(
    {
      assetMediaCreateDto: {
        assetData: new File([data], 'throwaway.jpg'),
        fileCreatedAt: now,
        fileModifiedAt: now,
      },
    },
    raw(uploader.token),
  );
  for (let attempt = 0; attempt < 60; attempt++) {
    const ready = await gateway
      .openMedia({ type: 'session', token: uploader.token }, id, 'preview')
      .then(async (response) => (await response.body?.cancel(), true))
      .catch(() => false);
    if (ready) return id;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('Thumbnail was not generated in time');
}

export const deleteAssets = (session: ImmichSession, ids: string[]) =>
  sdk.deleteAssets({ assetBulkDeleteDto: { ids, force: true } }, raw(session.token));
