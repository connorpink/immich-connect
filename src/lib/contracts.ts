/** The public API's shapes, shared by the server, the web app and the generated OpenAPI document. */
import { z } from 'zod';

export const MAX_MESSAGE_LENGTH = 4000;
export const MAX_PHOTOS_PER_MESSAGE = 500;
/** How many photos of a message are shown in the chat itself. The gallery loads the rest. */
export const PHOTOS_IN_CHAT = 4;
export const MAX_GROUP_SIZE = 50;
export const MAX_TITLE_LENGTH = 80;
export const MAX_SEARCH_LENGTH = 200;
/** The most messages one request can ask for. Without asking for more, it is 50. */
export const MAX_MESSAGE_PAGE = 500;
/** How much of a message a reply to it shows. */
export const MAX_QUOTE_LENGTH = 200;
/** The reactions offered first, and how screen readers should call them. */
export const REACTIONS = {
  '❤️': 'Love',
  '👍': 'Like',
  '👎': 'Dislike',
  '😂': 'Haha',
  '😮': 'Wow',
  '😢': 'Sad',
  '🔥': 'Fire',
} as const;

/**
 * Whether this is exactly one emoji, of any kind and skin color. The pattern is only made when
 * needed: browsers from before 2023 do not know it, and there nothing counts as an emoji.
 */
export function isEmoji(text: string): boolean {
  try {
    return new RegExp('^\\p{RGI_Emoji}$', 'v').test(text);
  } catch {
    return false;
  }
}

/** Text for the database, which cannot store the null character. */
const Text = z.string().refine((text) => !text.includes('\0'), 'contains a null character');

export const Person = z.object({
  /** Immich user ID. */
  id: z.uuid(),
  name: z.string(),
});

/** The logged-in user. This ID is Connect's own, not the one in Immich. */
export const Me = z.object({ id: z.uuid(), name: z.string() });

/** My account as Immich has it now. Connect does not store the email address. */
export const Profile = z.object({ name: z.string(), email: z.string() });

export const LoginRequest = z.object({
  email: z.string().trim().min(1).max(320),
  password: z.string().min(1).max(1024),
});

/** A photo or video inside a message. */
export const MessagePhoto = z.object({
  /** Connect's own ID. The Immich asset ID is not given to recipients. */
  id: z.uuid(),
  /** Not the sender when someone was sent a photo of their own. */
  ownerId: z.uuid(),
  kind: z.enum(['image', 'video']),
  width: z.number().nullable(),
  height: z.number().nullable(),
  durationMs: z.number().nullable(),
});

/** The start of the message that a reply is about. */
export const Quote = z.object({
  id: z.uuid(),
  seq: z.number(),
  senderId: z.uuid(),
  senderName: z.string(),
  body: z.string(),
  /** The one the reply is about, or else the first, if there are any. */
  photo: MessagePhoto.nullable(),
  /** Where that photo is in its message. Null when the reply is about the whole message. */
  photoIndex: z.number().nullable(),
  unsent: z.boolean(),
});

/** Each person has at most one per message. */
export const Reaction = z.object({
  userId: z.uuid(),
  /** Also known for people who have left. */
  name: z.string(),
  /** Not limited to today's list, so that an open app survives an addition to it. */
  emoji: z.string(),
});

/** One message, or a line about a change to the group (see `notice`). */
export const Message = z.object({
  id: z.uuid(),
  seq: z.number(),
  conversationId: z.uuid(),
  senderId: z.uuid(),
  /** Also known for people who have left. */
  senderName: z.string(),
  /** A change to the group. `body` is then the other person's name or the new title. */
  notice: z.enum(['created', 'added', 'removed', 'left', 'renamed']).nullable(),
  clientId: z.uuid(),
  body: z.string(),
  /** The first few. GET /messages/{id}/photos has all of them. */
  photos: z.array(MessagePhoto),
  photoCount: z.number(),
  /** How many of them belong to the sender. The others belong to whoever they were sent to. */
  senderPhotoCount: z.number(),
  /** The sender lets recipients copy the originals to their own Immich library. */
  canSave: z.boolean(),
  /** How many photos that applies to. Photos already belonging to the recipient do not count. */
  saveCount: z.number(),
  /** Null too when the viewer joined after that message. */
  replyTo: Quote.nullable(),
  /** Oldest first. */
  reactions: z.array(Reaction),
  createdAt: z.iso.datetime(),
  edited: z.boolean(),
  unsent: z.boolean(),
});

/** Someone in a conversation. `id` is Connect's own user ID. */
export const Member = z.object({
  id: z.uuid(),
  immichUserId: z.uuid(),
  name: z.string(),
  lastReadSeq: z.number(),
});

/** A chat, as it appears in the list of the logged-in user. */
export const Conversation = z.object({
  id: z.uuid(),
  kind: z.enum(['direct', 'group']),
  title: z.string().nullable(),
  /** Groups only: the member who may remove others. */
  ownerId: z.uuid().nullable(),
  members: z.array(Member),
  lastMessage: Message.nullable(),
  unreadCount: z.number(),
  /** No notifications about this chat. */
  muted: z.boolean(),
});

export const StartConversationRequest = z.object({ immichUserId: z.uuid() });

const People = z
  .array(z.uuid())
  .min(1)
  .max(MAX_GROUP_SIZE - 1);
const Title = Text.trim().max(MAX_TITLE_LENGTH);
export const CreateGroupRequest = z.object({ title: Title.default(''), immichUserIds: People });
/** An empty title goes back to showing the members' names. */
export const RenameGroupRequest = z.object({ title: Title });
export const AddMembersRequest = z.object({ immichUserIds: People });
export const CreateAlbumRequest = z.object({ name: Text.trim().min(1).max(200) });
export const SavePhotoRequest = z.object({ albumId: z.uuid().optional() });
export const SavePhotoResult = z.object({
  /**
   * already: the library had this file. trashed: it did, but in the trash, where it was left.
   * added: it was my own photo, so it only joined the album.
   */
  result: z.enum(['saved', 'already', 'trashed', 'added']),
});
/** Answer to every request that creates something. */
export const Created = z.object({ id: z.uuid() });

export const SendMessageRequest = z
  .object({
    /**
     * Chosen by the client. Sending the same one twice creates one message. With different content the
     * second time, the answer is `AlreadySent`.
     */
    clientId: z.uuid(),
    body: Text.trim().max(MAX_MESSAGE_LENGTH).default(''),
    assetIds: z.array(z.uuid()).max(MAX_PHOTOS_PER_MESSAGE).default([]),
    allowSave: z.boolean().default(false),
    /** The message this one answers. */
    replyTo: z.uuid().optional(),
    /** One photo of that message, if the answer is about that one. */
    replyPhoto: z.uuid().optional(),
  })
  .refine((m) => !m.replyPhoto || m.replyTo, 'replyPhoto needs replyTo')
  .refine((m) => m.body.length > 0 || m.assetIds.length > 0, 'Write something or add a photo')
  .refine((m) => new Set(m.assetIds).size === m.assetIds.length, 'The same photo is listed twice');

/** An empty text is allowed only for messages with photos. */
export const EditMessageRequest = z.object({
  body: Text.trim().max(MAX_MESSAGE_LENGTH),
});
/** Null takes the reaction back. */
export const ReactionRequest = z.object({
  emoji: z.string().max(64).refine(isEmoji, 'is not one emoji').nullable(),
});
export const MarkReadRequest = z.object({ seq: z.int().min(0) });

/** A photo to choose from. Only the person who may see it in Immich gets this. */
export const LibraryPhoto = z.object({
  /** Immich asset ID. */
  id: z.uuid(),
  /** Immich user ID. */
  ownerId: z.uuid(),
  /** Photos of someone else can only be sent to that person. */
  own: z.boolean(),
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
/** A photo in the overview of a chat, with what is needed from its message. */
export const SharedPhoto = MessagePhoto.extend({
  messageId: z.uuid(),
  senderId: z.uuid(),
  /** See Message. */
  canSave: z.boolean(),
  sentAt: z.iso.datetime(),
});
export const SharedPhotoPage = z.object({
  photos: z.array(SharedPhoto),
  /** Pass as `after` to get the next page. */
  next: z.string().nullable(),
});
/** Finds messages that contain all of these words. */
export const SearchRequest = z.object({
  query: Text.trim().min(1).max(MAX_SEARCH_LENGTH),
  /** Leave out to search all chats. */
  conversationId: z.uuid().optional(),
  /** For the next page: the `seq` of the first message of this one. */
  before: z.int().positive().optional(),
});
/** One login. The ID cannot be used to log in. */
export const Device = z.object({
  id: z.uuid(),
  /** Such as "Safari on iPhone". */
  name: z.string(),
  /** The one making this request. */
  current: z.boolean(),
  signedInAt: z.iso.datetime(),
  lastSeenAt: z.iso.datetime(),
  notifications: z.boolean(),
});
export const DeviceList = z.object({ devices: z.array(Device) });
/** An Immich album, owned by the user or shared with them. */
export const Album = z.object({
  id: z.uuid(),
  name: z.string(),
  count: z.number(),
  coverId: z.uuid().nullable(),
  /** May contain photos of other people. */
  shared: z.boolean(),
  own: z.boolean(),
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
  hasMore: z.boolean(),
});
export const ClearOutboxRequest = z.object({
  assetIds: z.array(z.uuid()).min(1).max(MAX_PHOTOS_PER_MESSAGE),
});
/** The server's public key, which browsers ask for when they register for notifications. */
export const PushKey = z.object({ publicKey: z.string() });
const base64url = (bytes: number) =>
  z
    .string()
    .regex(/^[\w-]+=*$/)
    .transform((value) => value.replace(/=+$/, ''))
    .refine((value) => value.length === Math.ceil((bytes * 8) / 6), 'has the wrong length');
/** What a browser's PushSubscription looks like as JSON. */
export const PushSubscriptionRequest = z.object({
  endpoint: z.url({ protocol: /^https$/ }).max(2000),
  keys: z.object({ p256dh: base64url(65), auth: base64url(16) }),
});
export const MuteRequest = z.object({ muted: z.boolean() });
/** The body of every failed request. `message` is safe to show. */
export const ApiError = z.object({ error: z.object({ code: z.string(), message: z.string() }) });
/** The answer to a second send with the same `clientId` but different content. Nothing was changed. */
export const AlreadySent = ApiError.extend({
  /** The message that exists. */
  sent: Message,
  /** Only the text differs, so editing that message leads to what was asked for. */
  onlyText: z.boolean(),
});

/** Sent over GET /api/v1/events. Carries IDs only; clients then fetch what they may see. */
export const LiveEvent = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('message'),
    conversationId: z.uuid(),
    /** Set when an existing message changed. Otherwise there is a new one. */
    messageId: z.uuid().optional(),
  }),
  z.object({ type: z.literal('read'), conversationId: z.uuid() }),
]);

/** The encrypted content of a notification. Holds no message text. */
export interface PushMessage {
  title: string;
  conversationId: string;
  /** Unread messages in all chats that are not muted, for the number on the app's icon. */
  unread: number;
}

export type Person = z.infer<typeof Person>;
export type Me = z.infer<typeof Me>;
export type Quote = z.infer<typeof Quote>;
export type Message = z.infer<typeof Message>;
export type MessagePhoto = z.infer<typeof MessagePhoto>;
export type SharedPhoto = z.infer<typeof SharedPhoto>;
export type SearchRequest = z.infer<typeof SearchRequest>;
export type Device = z.infer<typeof Device>;
export type Member = z.infer<typeof Member>;
export type Conversation = z.infer<typeof Conversation>;
export type LibraryPhoto = z.infer<typeof LibraryPhoto>;
export type Album = z.infer<typeof Album>;
export type FaceList = z.infer<typeof FaceList>;
export type Outbox = z.infer<typeof Outbox>;
export type LiveEvent = z.infer<typeof LiveEvent>;
export type SendMessageRequest = z.infer<typeof SendMessageRequest>;
export type SavePhotoResult = z.infer<typeof SavePhotoResult>;
