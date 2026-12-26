# Database

Connect has its own PostgreSQL database and never touches Immich's. Migrations are in `src/lib/server/db/migrations.ts` and run at startup.

| Table                  | Holds                                                                                                                                                                                                                              |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                | Connect's own user ID, the last known name, and the ID of the "Send with Connect" album                                                                                                                                            |
| `identities`           | Links a user to an external account. Only `immich` for now                                                                                                                                                                         |
| `sessions`             | Hash of the browser cookie, encrypted Immich token, expiry, and a short name of the device                                                                                                                                         |
| `conversations`        | One row per chat, direct or group. `direct_key` allows one direct chat per pair. Groups have an owner and an optional `title`                                                                                                      |
| `conversation_members` | Who is in a chat, how far they have read, and `joined_seq`: they see only later messages. `muted` turns off notifications                                                                                                          |
| `push_subscriptions`   | Where to send notifications for one login: address and keys of the browser. Deleted with the session                                                                                                                               |
| `push_keys`            | One row: the key pair that identifies this server to push services. The private key is encrypted                                                                                                                                   |
| `messages`             | Text, sender, order (`seq`), unsent time, whether recipients may save the photos, the message it answers (`reply_to`) and the photo in it (`reply_photo`), when it was last edited, and `notice` for lines such as "Ann added Ben" |
| `message_reactions`    | One emoji per person and message. Deleted when the message is unsent                                                                                                                                                               |
| `message_assets`       | References to Immich photos: ID, owner, kind and size. When the owner is not the sender, it was sent back to its owner and has no link. `removed_at` is set when the owner locks the photo                                         |
| `media_grants`         | The share link behind a message's own photos: its ID, encrypted key and state                                                                                                                                                      |

## Choices

- **Separate user IDs**, so another login method can be added without changing messages.
- **`seq` orders messages**, not time. Sends and group changes lock their conversation, so a lower number never appears after a higher one, and nobody can send after being removed.
- **`client_id` is unique per sender**, so a retried send creates one message. See [ADR 16](adr/0016-sending-again.md).
- **Unsent messages** keep an empty row, so the chat can show that something was removed. The text is erased.
- **Link states:** `active`, then `revoke_pending` (key erased, link not yet deleted in Immich), then `revoked`.

## Not stored

Passwords, email addresses (Settings reads your own from Immich each time), media files and thumbnails. Messages are stored as plain text.

Back up the encryption key separately. Without it, everyone must log in again and photos already shared stop opening.
