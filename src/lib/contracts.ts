/** The public API's shapes, shared by the server, the web app and the generated OpenAPI document. */
import { z } from 'zod';

export const MAX_MESSAGE_LENGTH = 4000;
export const MAX_PHOTOS_PER_MESSAGE = 500;
/** How many photos of a message are shown in the chat itself. The gallery loads the rest. */
export const PHOTOS_IN_CHAT = 4;

export const Person = z.object({
  /** Immich user ID. */
  id: z.uuid(),
  name: z.string(),
});

export const Me = z.object({ id: z.uuid(), name: z.string() });

export const LoginRequest = z.object({
  email: z.string().trim().min(1).max(320),
  password: z.string().min(1).max(1024),
});

export const MessagePhoto = z.object({
  /** Connect's own ID. The Immich asset ID is not given to recipients. */
  id: z.uuid(),
  kind: z.enum(['image', 'video']),
  width: z.number().nullable(),
  height: z.number().nullable(),
  durationMs: z.number().nullable(),
});

export const Message = z.object({
  id: z.uuid(),
  seq: z.number(),
  conversationId: z.uuid(),
  senderId: z.uuid(),
  clientId: z.uuid(),
  body: z.string(),
  /** The first few. GET /messages/{id}/photos has all of them. */
  photos: z.array(MessagePhoto),
  photoCount: z.number(),
  createdAt: z.iso.datetime(),
  unsent: z.boolean(),
});

export const Member = z.object({
  id: z.uuid(),
  immichUserId: z.uuid(),
  name: z.string(),
  lastReadSeq: z.number(),
});

export const Conversation = z.object({
  id: z.uuid(),
  kind: z.enum(['direct']),
  members: z.array(Member),
  lastMessage: Message.nullable(),
  unreadCount: z.number(),
});

export const StartConversationRequest = z.object({ immichUserId: z.uuid() });

export const SendMessageRequest = z
  .object({
    /** Chosen by the client. Sending the same one twice creates one message. */
    clientId: z.uuid(),
    body: z.string().trim().max(MAX_MESSAGE_LENGTH).default(''),
    assetIds: z.array(z.uuid()).max(MAX_PHOTOS_PER_MESSAGE).default([]),
  })
  .refine((m) => m.body.length > 0 || m.assetIds.length > 0, 'Write something or add a photo')
  .refine((m) => new Set(m.assetIds).size === m.assetIds.length, 'The same photo is listed twice');

export const MarkReadRequest = z.object({ seq: z.int().min(0) });

export const LibraryPhoto = z.object({
  /** Immich asset ID, of the user's own photo. */
  id: z.uuid(),
  kind: z.enum(['image', 'video']),
  durationMs: z.number().nullable(),
  takenAt: z.string(),
});

export const ConversationList = z.object({ conversations: z.array(Conversation) });
export const PeopleList = z.object({ people: z.array(Person) });
export const MessagePage = z.object({ messages: z.array(Message), hasMore: z.boolean() });
export const LibraryPage = z.object({
  photos: z.array(LibraryPhoto),
  nextCursor: z.string().nullable(),
});
export const MessagePhotoPage = z.object({
  photos: z.array(MessagePhoto),
  /** Pass as `after` to get the next page. */
  next: z.number().nullable(),
});
export const Album = z.object({
  id: z.uuid(),
  name: z.string(),
  count: z.number(),
  coverId: z.uuid().nullable(),
  /** May contain photos of other people, which cannot be sent. */
  shared: z.boolean(),
});
export const AlbumList = z.object({ albums: z.array(Album) });
/** People recognized in the user's photos. Unnamed ones have an empty name. */
export const FaceList = z.object({
  people: z.array(z.object({ id: z.uuid(), name: z.string() })),
});
/** Photos collected in the Immich app, waiting to be sent. */
export const Outbox = z.object({
  albumName: z.string(),
  ready: z.boolean(),
  albumId: z.uuid().nullable(),
  photos: z.array(LibraryPhoto),
  /** Photos in the album that belong to someone else. */
  skipped: z.number(),
  hasMore: z.boolean(),
});
export const ClearOutboxRequest = z.object({
  assetIds: z.array(z.uuid()).min(1).max(MAX_PHOTOS_PER_MESSAGE),
});
export const ApiError = z.object({ error: z.object({ code: z.string(), message: z.string() }) });

/** Sent over GET /api/v1/events. Carries IDs only; clients then fetch what they may see. */
export const LiveEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('message'), conversationId: z.uuid() }),
  z.object({ type: z.literal('read'), conversationId: z.uuid() }),
]);

export type Person = z.infer<typeof Person>;
export type Me = z.infer<typeof Me>;
export type Message = z.infer<typeof Message>;
export type MessagePhoto = z.infer<typeof MessagePhoto>;
export type Conversation = z.infer<typeof Conversation>;
export type LibraryPhoto = z.infer<typeof LibraryPhoto>;
export type Album = z.infer<typeof Album>;
export type FaceList = z.infer<typeof FaceList>;
export type Outbox = z.infer<typeof Outbox>;
export type LiveEvent = z.infer<typeof LiveEvent>;
export type SendMessageRequest = z.infer<typeof SendMessageRequest>;
