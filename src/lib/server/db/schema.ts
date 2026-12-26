import type { ColumnType, Generated } from 'kysely';

type Timestamp = ColumnType<Date, Date | undefined, Date>;

/** What a line such as "Ann added Ben" is about. */
export type Notice = 'created' | 'added' | 'removed' | 'left' | 'renamed';

/** The tables as Kysely sees them. Must match migrations.ts. See docs/database-design.md. */
export interface Database {
  users: {
    id: Generated<string>;
    display_name: string;
    /** The Immich album whose photos are waiting to be sent. */
    outbox_album_id: string | null;
    created_at: Timestamp;
    updated_at: Timestamp;
  };
  identities: { provider: 'immich'; external_id: string; user_id: string };
  sessions: {
    id: string;
    token_hash: Buffer;
    user_id: string;
    immich_token: Buffer;
    /** Such as "Safari on iPhone". Null for logins from before this was stored. */
    device: string | null;
    created_at: Timestamp;
    last_seen_at: Timestamp;
    expires_at: Date;
  };
  conversations: {
    id: Generated<string>;
    kind: 'direct' | 'group';
    direct_key: string | null;
    /** Groups only. Without one, the app shows the members' names. */
    title: string | null;
    /** Groups only: may remove others. */
    owner_id: string | null;
    created_at: Timestamp;
    last_message_at: Date | null;
  };
  conversation_members: {
    conversation_id: string;
    user_id: string;
    joined_at: Timestamp;
    last_read_seq: Generated<number>;
    /** Members see only messages after this one. */
    joined_seq: Generated<number>;
    /** No notifications about this chat. */
    muted: Generated<boolean>;
  };
  /** Where to send notifications for one login: an address at Apple, Google, Mozilla or Microsoft. */
  push_subscriptions: {
    session_id: string;
    endpoint: string;
    p256dh: string;
    auth: string;
    created_at: Timestamp;
  };
  /** One row: the key pair with which this server identifies itself to push services. */
  push_keys: { id: number; public_key: string; private_key: Buffer };
  messages: {
    id: string;
    seq: Generated<number>;
    conversation_id: string;
    sender_id: string;
    client_id: string;
    body: string;
    /** Set for "Ann added Ben" lines. `body` is then the other person's name or the new title. */
    notice: Notice | null;
    /** The sender lets recipients copy the original files. */
    allow_save: Generated<boolean>;
    reply_to: string | null;
    /** The photo of that message which this one is about. */
    reply_photo: string | null;
    edited_at: Date | null;
    created_at: Timestamp;
    deleted_at: Date | null;
  };
  /** One row per person and message. */
  message_reactions: {
    message_id: string;
    user_id: string;
    emoji: string;
    created_at: Timestamp;
  };
  message_assets: {
    id: Generated<string>;
    message_id: string;
    position: number;
    owner_id: string;
    immich_asset_id: string;
    kind: 'image' | 'video';
    width: number | null;
    height: number | null;
    duration_ms: number | null;
    /** Set when the owner locked this photo after sharing it. */
    removed_at: ColumnType<Date | null, never, Date>;
  };
  media_grants: {
    message_id: string;
    owner_id: string;
    strategy: 'shared-link';
    external_id: string;
    secret: Buffer | null;
    status: 'active' | 'revoke_pending' | 'revoked';
    created_at: Timestamp;
  };
}
