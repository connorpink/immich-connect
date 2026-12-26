import { z } from 'zod';

/** Only the fields Connect reads. Anything else in Immich's responses may change freely. */
export const user = z.object({
  id: z.uuid(),
  name: z.string().nullable(),
  profileImagePath: z.string().nullable(),
});

/** Immich tells more about the person who asks than about others. */
export const me = user.extend({ email: z.string() });

export const login = z.object({ accessToken: z.string().min(1) });

export const asset = z.object({
  id: z.uuid(),
  ownerId: z.uuid(),
  type: z.string(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  duration: z.number().nullable(),
  fileCreatedAt: z.string(),
  isTrashed: z.boolean(),
  visibility: z.string(),
});

export const assetPage = z.object({
  assets: z.object({ items: z.array(asset), nextCursor: z.string().nullable() }),
});

export const album = z.object({
  id: z.uuid(),
  albumName: z.string(),
  assetCount: z.number(),
  albumThumbnailAssetId: z.uuid().nullable(),
  shared: z.boolean(),
  /** The first entry is the owner. */
  albumUsers: z.array(z.object({ user: z.object({ id: z.uuid() }) })).min(1),
});

export const original = z.object({
  originalFileName: z.string(),
  fileCreatedAt: z.string(),
  fileModifiedAt: z.string(),
});
export const uploaded = z.object({ id: z.uuid(), status: z.string() });
/**
 * One line of the sync stream. The second part of `ack` is a UUID that contains the time of the
 * change.
 */
export const albumAddition = z.object({
  type: z.string(),
  ack: z.string(),
  data: z.object({ albumId: z.string().optional(), assetId: z.string().optional() }),
});

export const people = z.object({
  people: z.array(z.object({ id: z.uuid(), name: z.string().nullable() })),
});

export const months = z.array(z.object({ timeBucket: z.iso.date() }));
/** One month of photos, as columns. */
export const month = z
  .object({
    id: z.array(z.uuid()),
    isImage: z.array(z.boolean()),
    duration: z.array(z.number().nullable()),
    fileCreatedAt: z.array(z.string()),
  })
  .refine(({ id, ...columns }) =>
    Object.values(columns).every((column) => column.length === id.length),
  );

export const share = z.object({ id: z.uuid(), key: z.string().min(1) });
export const shareAssets = z.object({
  assets: z.array(z.object({ id: z.uuid(), visibility: z.string() })),
});
export const oidcStart = z.object({ url: z.url() });

export const publicConfig = z.object({
  oauth: z.object({ enabled: z.boolean(), buttonText: z.string() }),
  passwordLogin: z.object({ enabled: z.boolean() }),
});
