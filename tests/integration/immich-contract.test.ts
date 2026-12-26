/**
 * What Connect relies on Immich to do, checked against a real server. When a new Immich version
 * breaks one of these, fix its adapter; when it breaks a "known gap", the workaround can go.
 */
import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readVersion, type ImmichSession } from '../../src/lib/server/immich/index.ts';
import {
  deleteAssets,
  gateway,
  immichUrl,
  logIn,
  myAssets,
  raw,
  sdk,
  uploadCopy,
} from './helpers.ts';

let alice: ImmichSession, bob: ImmichSession;
const uploaded: string[] = [];
const upload = async () => {
  const id = await uploadCopy(alice);
  uploaded.push(id);
  return id;
};

beforeAll(async () => {
  [alice, bob] = await Promise.all([logIn('alice'), logIn('bob')]);
});
afterAll(async () => {
  if (uploaded.length) await deleteAssets(alice, uploaded);
  await Promise.all([alice, bob].map((session) => gateway.logout(session.token)));
});

describe('accounts', () => {
  it('reports a supported version', async () => {
    expect((await readVersion(immichUrl)).major).toBe(gateway.supports.major);
  });

  it('refuses a wrong password', async () => {
    await expect(gateway.loginWithPassword('alice@example.test', 'wrong')).rejects.toMatchObject({
      reason: 'unauthorized',
    });
  });

  it('lists users without exposing email addresses', async () => {
    const users = await gateway.listVisibleUsers(alice.token);
    expect(users.map((user) => user.name)).toEqual(
      expect.arrayContaining(['Alice', 'Bob', 'Carol']),
    );
    expect(JSON.stringify(users)).not.toContain('@');
  });

  it('invalidates a session on logout and names the device', async () => {
    const session = await logIn('carol');
    const devices = await sdk.getSessions(raw(session.token));
    expect(devices.find((device) => device.current)?.deviceType).toBe('Immich Connect');
    await gateway.logout(session.token);
    await expect(gateway.getMe(session.token)).rejects.toMatchObject({ reason: 'unauthorized' });
  });

  it('starts OIDC for a callback address that belongs to Connect', async () => {
    const redirectUri = 'http://localhost:13100/auth/oidc/callback';
    const url = new URL(
      await gateway.startOidc({
        redirectUri,
        state: 'state-from-connect',
        codeChallenge: createHash('sha256').update(randomBytes(32)).digest('base64url'),
      }),
    );
    expect(url.host).toBe('dex.localhost:15556');
    expect(url.searchParams.get('redirect_uri')).toBe(redirectUri);
    expect(url.searchParams.get('state')).toBe('state-from-connect');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  });
});

describe('photos', () => {
  it('pages through my own photos', async () => {
    const first = await myAssets(alice, 3);
    expect(first.assets).toHaveLength(3);
    expect(first.nextCursor).not.toBeNull();
    const second = await myAssets(alice, 3, first.nextCursor!);
    const ids = [...first.assets, ...second.assets].map((asset) => asset.id);
    expect(new Set(ids).size).toBe(6);
    expect(first.assets.every((asset) => asset.ownerId === alice.user.id)).toBe(true);
  });

  it('refuses a guessed photo id', async () => {
    const [photo] = (await myAssets(alice, 1)).assets;
    expect(await gateway.getAsset(bob.token, photo!.id)).toBeNull();
    await expect(
      gateway.openMedia({ type: 'session', token: bob.token }, photo!.id, 'preview'),
    ).rejects.toMatchObject({ reason: 'rejected' });
  });
});

it('tells when photos were added to an album', async () => {
  const [first, second] = [await upload(), await upload()];
  const albumId = await gateway.createAlbum(alice.token, `Order ${crypto.randomUUID()}`, '');
  const start = Date.now();
  await gateway.addToAlbum(alice.token, albumId, [second]);
  await new Promise((resolve) => setTimeout(resolve, 100));
  await gateway.addToAlbum(alice.token, albumId, [first]);
  const added = await gateway.readAlbumAdditions(alice.token, albumId);
  expect([...added.keys()].sort()).toEqual([first, second].sort());
  expect(added.get(first)!).toBeGreaterThan(added.get(second)!);
  expect(Math.abs(added.get(second)! - start)).toBeLessThan(10_000);
  await sdk.deleteAlbum({ id: albumId }, raw(alice.token));
});

describe('share links', () => {
  it('opens only the shared photo, without details or the original', async () => {
    const shared = await upload();
    const [other] = (await myAssets(alice, 5)).assets.filter((asset) => asset.id !== shared);
    const share = await gateway.createShare(alice.token, [shared]);
    const credential = { type: 'share', key: share.key } as const;

    const preview = await gateway.openMedia(credential, shared, 'preview');
    expect(preview.headers.get('content-type')).toMatch(/^image\//);
    await preview.body?.cancel();
    await expect(gateway.openMedia(credential, other!.id, 'preview')).rejects.toThrow();

    const headers = { 'x-immich-share-key': share.key };
    const original = await fetch(`${immichUrl}/api/assets/${shared}/original`, { headers });
    expect(original.ok).toBe(false);
    const details = await fetch(`${immichUrl}/api/assets/${shared}`, { headers });
    const body = await details.text();
    expect(body).not.toContain('exifInfo');
    expect(body).not.toContain('originalFileName');

    await gateway.deleteShare(alice.token, share.id);
    await expect(gateway.openMedia(credential, shared, 'preview')).rejects.toMatchObject({
      reason: 'unauthorized',
    });
    await gateway.deleteShare(alice.token, share.id); // already gone: not an error
  });

  it('hands over the untouched original only when the link allows it', async () => {
    const photo = await upload();
    const closed = await gateway.createShare(alice.token, [photo]);
    await expect(gateway.openOriginal({ type: 'share', key: closed.key }, photo)).rejects.toThrow();
    const open = await gateway.createShare(alice.token, [photo], { originals: true });
    const file = await gateway.openOriginal({ type: 'share', key: open.key }, photo);
    expect(file.fileName).toBe('throwaway.jpg');
    const bytes = Buffer.from(await file.response.arrayBuffer());
    const { checksum } = await sdk.getAssetInfo({ id: photo }, raw(alice.token));
    expect(createHash('sha1').update(bytes).digest('base64')).toBe(checksum);

    // Uploading it for Bob makes one copy, however often it is done.
    const copies = [
      await gateway.upload(
        bob.token,
        await gateway.openOriginal({ type: 'share', key: open.key }, photo),
      ),
      await gateway.upload(
        bob.token,
        await gateway.openOriginal({ type: 'share', key: open.key }, photo),
      ),
    ];
    expect(copies.map((copy) => copy.duplicate)).toEqual([false, true]);
    expect(copies[1]!.id).toBe(copies[0]!.id);
    await deleteAssets(bob, [copies[0]!.id]);
    for (const share of [closed, open]) await gateway.deleteShare(alice.token, share.id);
  });

  it('streams video in ranges', async () => {
    const clip = (await myAssets(bob, 50)).assets.find((asset) => asset.kind === 'video');
    const share = await gateway.createShare(bob.token, [clip!.id]);
    const part = await gateway.openMedia(
      { type: 'share', key: share.key },
      clip!.id,
      'video',
      'bytes=0-99',
    );
    expect(part.status).toBe(206);
    expect((await part.arrayBuffer()).byteLength).toBe(100);
    await gateway.deleteShare(bob.token, share.id);
  });

  it('cannot be created for a photo of someone else', async () => {
    const [photo] = (await myAssets(alice, 1)).assets;
    await expect(gateway.createShare(bob.token, [photo!.id])).rejects.toMatchObject({
      reason: 'rejected',
    });
  });

  it('known gap: a link still opens a photo that was moved to the locked folder', async () => {
    const photo = await upload();
    const share = await gateway.createShare(alice.token, [photo]);
    await sdk.updateAssets(
      { assetBulkUpdateDto: { ids: [photo], visibility: sdk.AssetVisibility.Locked } },
      raw(alice.token),
    );
    const response = await gateway.openMedia({ type: 'share', key: share.key }, photo, 'preview');
    expect(response.status).toBe(200);
    await response.body?.cancel();
    // What Connect uses to notice it: the owner's normal session no longer sees the photo.
    expect(await gateway.getAsset(alice.token, photo)).toBeNull();
    expect(await gateway.listLockedInShare(alice.token, share.id)).toEqual([photo]);
    await gateway.removeFromShare(alice.token, share.id, [photo]);
    await expect(
      gateway.openMedia({ type: 'share', key: share.key }, photo, 'preview'),
    ).rejects.toThrow();
    await gateway.deleteShare(alice.token, share.id);
    uploaded.splice(uploaded.indexOf(photo), 1);
  });

  it('stops opening a photo that was moved to the trash', async () => {
    const photo = await upload();
    const share = await gateway.createShare(alice.token, [photo]);
    await sdk.deleteAssets({ assetBulkDeleteDto: { ids: [photo] } }, raw(alice.token));
    await expect(
      gateway.openMedia({ type: 'share', key: share.key }, photo, 'preview'),
    ).rejects.toThrow();
    await gateway.deleteShare(alice.token, share.id);
  });
});
