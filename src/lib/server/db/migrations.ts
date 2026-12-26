import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Append only. Never edit a migration that has been released. */
export const migrations: Record<string, Migration> = {
  '0001_initial': {
    async up(db) {
      const statements = [
        `create table users (
          id uuid primary key default gen_random_uuid(),
          display_name text not null,
          created_at timestamptz not null default now(),
          updated_at timestamptz not null default now()
        )`,
        `create table identities (
          provider text not null check (provider in ('immich')),
          external_id text not null,
          user_id uuid not null references users on delete cascade,
          primary key (provider, external_id),
          unique (user_id, provider)
        )`,
        `create table sessions (
          id uuid primary key,
          token_hash bytea not null unique,
          user_id uuid not null references users on delete cascade,
          immich_token bytea not null,
          created_at timestamptz not null default now(),
          last_seen_at timestamptz not null default now(),
          expires_at timestamptz not null
        )`,
        `create index sessions_user on sessions (user_id)`,
        `create table conversations (
          id uuid primary key default gen_random_uuid(),
          kind text not null check (kind in ('direct')),
          direct_key text unique,
          created_at timestamptz not null default now(),
          last_message_at timestamptz,
          check (kind <> 'direct' or direct_key is not null)
        )`,
        `create table conversation_members (
          conversation_id uuid not null references conversations on delete cascade,
          user_id uuid not null references users on delete cascade,
          joined_at timestamptz not null default now(),
          last_read_seq bigint not null default 0,
          primary key (conversation_id, user_id)
        )`,
        `create index conversation_members_user on conversation_members (user_id)`,
        `create table messages (
          id uuid primary key,
          seq bigint generated always as identity unique,
          conversation_id uuid not null references conversations on delete cascade,
          sender_id uuid not null references users on delete cascade,
          client_id uuid not null,
          body text not null check (char_length(body) <= 4000),
          created_at timestamptz not null default now(),
          deleted_at timestamptz,
          unique (sender_id, client_id)
        )`,
        `create index messages_conversation on messages (conversation_id, seq desc)`,
        `create table message_assets (
          id uuid primary key default gen_random_uuid(),
          message_id uuid not null references messages on delete cascade,
          position smallint not null,
          owner_id uuid not null references users on delete cascade,
          immich_asset_id uuid not null,
          kind text not null check (kind in ('image', 'video')),
          width integer,
          height integer,
          duration_ms integer,
          unique (message_id, position)
        )`,
        `create table media_grants (
          message_id uuid primary key references messages on delete cascade,
          owner_id uuid not null references users on delete cascade,
          strategy text not null check (strategy in ('shared-link')),
          external_id text not null,
          secret bytea,
          status text not null check (status in ('active', 'revoke_pending', 'revoked')),
          created_at timestamptz not null default now(),
          check (status <> 'active' or secret is not null)
        )`,
        `create index media_grants_pending on media_grants (owner_id) where status = 'revoke_pending'`,
      ];
      for (const statement of statements) await sql.raw(statement).execute(db);
    },
  },
  '0002_large_shares': {
    async up(db) {
      await sql`alter table message_assets add column removed_at timestamptz`.execute(db);
      await sql`alter table users add column outbox_album_id uuid`.execute(db);
    },
  },
  '0003_groups_and_saving': {
    async up(db) {
      const statements = [
        `alter table conversations drop constraint conversations_kind_check`,
        `alter table conversations add constraint conversations_kind_check
          check (kind in ('direct', 'group'))`,
        `alter table conversations add column title text check (char_length(title) <= 80)`,
        `alter table conversations add column owner_id uuid references users on delete set null`,
        `alter table conversation_members add column joined_seq bigint not null default 0`,
        `alter table messages add column notice text
          check (notice in ('created', 'added', 'removed', 'left', 'renamed'))`,
        `alter table messages add column allow_save boolean not null default false`,
      ];
      for (const statement of statements) await sql.raw(statement).execute(db);
    },
  },
  '0004_notifications': {
    async up(db) {
      const statements = [
        `alter table conversation_members add column muted boolean not null default false`,
        // One per login, so that logging out also ends the notifications.
        `create table push_subscriptions (
          session_id uuid primary key references sessions on delete cascade,
          endpoint text not null unique,
          p256dh text not null,
          auth text not null,
          created_at timestamptz not null default now()
        )`,
        `create table push_keys (
          id smallint primary key check (id = 1),
          public_key text not null,
          private_key bytea not null
        )`,
      ];
      for (const statement of statements) await sql.raw(statement).execute(db);
    },
  },
  '0005_replies_and_reactions': {
    async up(db) {
      const statements = [
        `alter table messages add column reply_to uuid references messages on delete set null`,
        `create index messages_reply_to on messages (reply_to) where reply_to is not null`,
        `create table message_reactions (
          message_id uuid not null references messages on delete cascade,
          user_id uuid not null references users on delete cascade,
          emoji text not null check (char_length(emoji) <= 16),
          created_at timestamptz not null default now(),
          primary key (message_id, user_id)
        )`,
      ];
      for (const statement of statements) await sql.raw(statement).execute(db);
    },
  },
  '0006_devices': {
    async up(db) {
      await sql`alter table sessions add column device text`.execute(db);
    },
  },
  '0007_edits_and_photo_replies': {
    async up(db) {
      const statements = [
        `alter table messages add column edited_at timestamptz`,
        `alter table messages add column reply_photo uuid
          references message_assets on delete set null`,
        `create index messages_reply_photo on messages (reply_photo) where reply_photo is not null`,
      ];
      for (const statement of statements) await sql.raw(statement).execute(db);
    },
  },
};
