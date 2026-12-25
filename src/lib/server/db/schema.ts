import type { ColumnType, Generated } from 'kysely';

type Timestamp = ColumnType<Date, Date | undefined, Date>;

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
    created_at: Timestamp;
    last_seen_at: Timestamp;
    expires_at: Date;
  };
  conversations: {
    id: Generated<string>;
    kind: 'direct';
    direct_key: string | null;
    created_at: Timestamp;
    last_message_at: Date | null;
  };
  conversation_members: {
    conversation_id: string;
    user_id: string;
    joined_at: Timestamp;
    last_read_seq: Generated<number>;
  };
  messages: {
    id: string;
    seq: Generated<number>;
    conversation_id: string;
    sender_id: string;
    client_id: string;
    body: string;
    created_at: Timestamp;
    deleted_at: Date | null;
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
