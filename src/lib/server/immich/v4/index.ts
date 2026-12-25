import * as sdk from '@immich/sdk';
import type { z } from 'zod';
import {
  ImmichError,
  type ImmichAsset,
  type ImmichGateway,
  type ImmichSession,
  type ImmichUser,
  type MediaCredential,
  type MediaVariant,
} from '../gateway.ts';
import * as schemas from './schemas.ts';

const TIMEOUT_MS = 15_000;
/** Shown to the user under "Authorized devices" in Immich. */
const DEVICE = {
  'user-agent': 'immich-connect',
  devicemodel: 'Immich Connect',
  devicetype: 'Server',
};

const toUser = (dto: z.infer<typeof schemas.user>): ImmichUser => ({
  id: dto.id,
  name: dto.name?.trim() || 'Unnamed user',
});

export const toAsset = (dto: z.infer<typeof schemas.asset>): ImmichAsset => ({
  id: dto.id,
  ownerId: dto.ownerId,
  kind: dto.type === 'VIDEO' ? 'video' : 'image',
  width: dto.width,
  height: dto.height,
  durationMs: dto.duration,
  takenAt: dto.fileCreatedAt,
  shareable:
    (dto.type === 'IMAGE' || dto.type === 'VIDEO') &&
    !dto.isTrashed &&
    (dto.visibility === 'timeline' || dto.visibility === 'archive'),
});

function statusToError(status: number, action: string): ImmichError {
  if (status === 401) return new ImmichError('unauthorized', `${action}: not authorized`, status);
  if (status >= 500 || status === 429)
    return new ImmichError('unavailable', `${action}: Immich returned ${status}`, status);
  return new ImmichError('rejected', `${action}: Immich returned ${status}`, status);
}

/** Runs one SDK call, checks the part of the response we use, and hides SDK errors. */
async function call<S extends z.ZodType>(
  action: string,
  schema: S,
  run: () => Promise<unknown>,
): Promise<z.infer<S>> {
  const data = await perform(action, run);
  const result = schema.safeParse(data);
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join('.')).join(', ');
    throw new ImmichError('unavailable', `${action}: unexpected response from Immich (${fields})`);
  }
  return result.data;
}

async function perform<T>(action: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (sdk.isHttpError(error)) throw statusToError(error.status, action);
    if (sdk.isMalformedResponseError(error)) throw statusToError(502, action);
    throw new ImmichError('unavailable', `${action}: could not reach Immich`);
  }
}

export function createV4Gateway(immichUrl: string): ImmichGateway {
  const baseUrl = `${immichUrl}/api`;

  // The SDK keeps credentials in a global, which would mix users up on a server. Always pass them
  // per request and never call its init().
  const options = (token?: string) => ({
    baseUrl,
    headers: { ...DEVICE, ...(token ? { authorization: `Bearer ${token}` } : {}) },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  async function getMe(token: string) {
    return toUser(await call('get profile', schemas.user, () => sdk.getMyUser(options(token))));
  }

  async function toSession(response: z.infer<typeof schemas.login>): Promise<ImmichSession> {
    return { token: response.accessToken, user: await getMe(response.accessToken) };
  }

  /** Files are streamed, so the timeout covers only the wait for the first byte. */
  async function openFile(path: string, headers: Record<string, string>): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch(`${baseUrl}${path}`, {
        headers: { ...DEVICE, ...headers },
        signal: controller.signal,
        // A redirect would lead to the original file, which Connect never serves.
        redirect: 'manual',
      });
    } catch {
      throw new ImmichError('unavailable', 'open file: could not reach Immich');
    } finally {
      clearTimeout(timer);
    }
    if (response.ok || response.status === 416) return response;
    await response.body?.cancel();
    throw statusToError(response.status, 'open file');
  }

  return {
    supports: { major: 4 },

    async loginOptions() {
      const config = await call('read login options', schemas.publicConfig, () =>
        sdk.getPublicConfig(options()),
      );
      return {
        password: config.passwordLogin.enabled,
        oidc: { enabled: config.oauth.enabled, buttonText: config.oauth.buttonText },
      };
    },

    async loginWithPassword(email, password) {
      return toSession(
        await call('log in', schemas.login, () =>
          sdk.login({ loginCredentialDto: { email, password } }, options()),
        ),
      );
    },

    async startOidc(input) {
      const { url } = await call('start OIDC login', schemas.oidcStart, () =>
        sdk.startOAuth({ oAuthConfigDto: input }, options()),
      );
      return url;
    },

    async finishOidc({ callbackUrl, state, codeVerifier }) {
      return toSession(
        await call('finish OIDC login', schemas.login, () =>
          sdk.finishOAuth(
            { oAuthCallbackDto: { url: callbackUrl, state, codeVerifier } },
            options(),
          ),
        ),
      );
    },

    async logout(token) {
      await perform('log out', () => sdk.logout(options(token)));
    },

    getMe,

    async listVisibleUsers(token) {
      const users = await call('list users', schemas.user.array(), () =>
        sdk.searchUsers(options(token)),
      );
      return users.map(toUser);
    },

    async isUserActive(token, userId) {
      try {
        await call('look up user', schemas.user, () => sdk.getUser({ id: userId }, options(token)));
        return true;
      } catch (error) {
        if (error instanceof ImmichError && error.reason === 'rejected') return false;
        throw error;
      }
    },

    async listMyAssets(token, { ownerId, cursor, limit, albumId, personId, before }) {
      const { assets } = await call('list photos', schemas.assetPage, () =>
        sdk.searchAssets(
          {
            metadataSearchDto: {
              size: limit,
              cursor,
              // Immich returns a cursor only for this newer request shape, not the flat fields.
              filter: {
                type: { in: [sdk.AssetTypeEnum.Image, sdk.AssetTypeEnum.Video] },
                visibility: { in: [sdk.AssetVisibility.Timeline, sdk.AssetVisibility.Archive] },
                ...(albumId ? { albumIds: { any: [albumId] } } : {}),
                ...(personId ? { personIds: { any: [personId] } } : {}),
                ...(before ? { takenAt: { lt: before } } : {}),
              },
              orderBy: {
                field: sdk.SearchOrderField.FileCreatedAt,
                direction: sdk.AssetOrder.Desc,
              },
            },
          },
          options(token),
        ),
      );
      // The search also covers partners whose photos are shown in this user's timeline.
      const mine = assets.items.map(toAsset).filter((asset) => asset.ownerId === ownerId);
      return {
        assets: mine,
        nextCursor: assets.nextCursor,
        skipped: assets.items.length - mine.length,
      };
    },

    async listAlbums(token) {
      const albums = await call('list albums', schemas.album.array(), () =>
        sdk.getAllAlbums({}, options(token)),
      );
      return albums.map((album) => ({
        id: album.id,
        name: album.albumName || 'Untitled album',
        count: album.assetCount,
        coverId: album.albumThumbnailAssetId,
        shared: album.shared,
      }));
    },

    async createAlbum(token, name, description) {
      const [existing] = await call('find album', schemas.album.array(), () =>
        sdk.getAllAlbums({ name, isOwned: true }, options(token)),
      );
      if (existing) return existing.id;
      const created = await call('create album', schemas.album, () =>
        sdk.createAlbum({ createAlbumDto: { albumName: name, description } }, options(token)),
      );
      return created.id;
    },

    async removeFromAlbum(token, albumId, assetIds) {
      await perform('remove from album', () =>
        sdk.removeAssetFromAlbum({ id: albumId, bulkIdsDto: { ids: assetIds } }, options(token)),
      );
    },

    async listPeople(token) {
      // Named people come first, so one page is enough to find anyone by name.
      const { people } = await call('list people', schemas.people, () =>
        sdk.getAllPeople({ size: 1000 }, options(token)),
      );
      return people.map(({ id, name }) => ({ id, name: name?.trim() ?? '' }));
    },

    async openPersonThumbnail(token, personId) {
      return openFile(`/people/${encodeURIComponent(personId)}/thumbnail`, {
        authorization: `Bearer ${token}`,
      });
    },

    async getAsset(token, assetId) {
      try {
        return toAsset(
          await call('read photo', schemas.asset, () =>
            sdk.getAssetInfo({ id: assetId }, options(token)),
          ),
        );
      } catch (error) {
        if (error instanceof ImmichError && error.reason === 'rejected') return null;
        throw error;
      }
    },

    async createShare(token, assetIds) {
      return call('create share link', schemas.share, () =>
        sdk.createSharedLink(
          {
            sharedLinkCreateDto: {
              type: sdk.SharedLinkType.Individual,
              assetIds,
              description: 'Immich Connect',
              allowUpload: false,
              allowDownload: false,
              showMetadata: false,
            },
          },
          options(token),
        ),
      );
    },

    async listLockedInShare(token, shareId) {
      try {
        const { assets } = await call('read share link', schemas.shareAssets, () =>
          sdk.getSharedLinkById({ id: shareId }, options(token)),
        );
        return assets.filter((asset) => asset.visibility === 'locked').map((asset) => asset.id);
      } catch (error) {
        if (error instanceof ImmichError && error.reason === 'rejected') return [];
        throw error;
      }
    },

    async removeFromShare(token, shareId, assetIds) {
      await perform('remove from share link', () =>
        sdk.removeSharedLinkAssets({ id: shareId, assetIdsDto: { assetIds } }, options(token)),
      );
    },

    async deleteShare(token, shareId) {
      try {
        await perform('delete share link', () =>
          sdk.removeSharedLink({ id: shareId }, options(token)),
        );
      } catch (error) {
        if (error instanceof ImmichError && error.reason === 'rejected') return;
        throw error;
      }
    },

    async openMedia(credential: MediaCredential, assetId, variant: MediaVariant, range) {
      const id = encodeURIComponent(assetId);
      const path =
        variant === 'video'
          ? `/assets/${id}/video/playback`
          : `/assets/${id}/thumbnail?size=${variant}`;
      // In a header, not the URL, so the key stays out of access logs.
      const headers: Record<string, string> =
        credential.type === 'share'
          ? { 'x-immich-share-key': credential.key }
          : { authorization: `Bearer ${credential.token}` };
      if (range) headers.range = range;
      return openFile(path, headers);
    },

    async openAvatar(token, userId) {
      return openFile(`/users/${encodeURIComponent(userId)}/profile-image`, {
        authorization: `Bearer ${token}`,
      });
    },
  };
}
