# Security

Connect is **not** end-to-end encrypted. The server's operator can read messages.

## What is protected, and how

| Threat                       | Protection                                                                                                                                          |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reading other people's chats | One membership check used by every operation. Outsiders get the same "not found" as for a chat that does not exist                                  |
| Guessed photo IDs            | Photos open by Connect's own ID and only for members. Immich IDs do not work there                                                                  |
| Impersonation                | The sender comes from the session, never from the request                                                                                           |
| Sharing someone else's photo | Immich must confirm that the sender owns it                                                                                                         |
| Stolen database              | Immich tokens and link keys are encrypted (AES-256-GCM) with a key kept outside it. Cookies are stored as hashes. Message text is **not** encrypted |
| Stolen cookie                | `HttpOnly`, `SameSite=Lax`; with HTTPS also `Secure` and `__Host-`. It never contains the Immich token                                              |
| Requests from other sites    | Every write checks the `Origin` header                                                                                                              |
| Script injection             | Text is always escaped, and a content security policy blocks foreign scripts                                                                        |
| Password guessing            | Login attempts are limited per address                                                                                                              |
| Leaks through logs           | Secrets, message text and email addresses are not logged. Fields with secret-like names are blanked                                                 |

Immich passwords are passed to Immich and never stored. Connect never uses an administrator account.

Connect changes a user's Immich library in two ways only: it creates and deletes its own share links, and, if the user turns it on, it creates the "Send with Connect" album and takes sent photos out of it. It never deletes photos.

## When access ends

| Event                                                      | Effect                                                             |
| ---------------------------------------------------------- | ------------------------------------------------------------------ |
| Logout                                                     | At once, in Connect and Immich                                     |
| Session ended in Immich, password changed, account deleted | Within about 30 seconds, plus up to 20 for an open live connection |
| Message unsent                                             | At once. The Immich link is deleted too                            |
| Link deleted in Immich                                     | At once                                                            |
| Photo locked, or its owner deleted                         | Within about 30 seconds of someone opening it                      |

Browsers may keep a photo they already showed for up to 5 minutes.

## Known limits

- **A leaked link key** works for anyone who can reach Immich, until the link is deleted. That is why keys stay on the server.
- **Immich session tokens have full account access.** Someone controlling the running Connect server could act as any logged-in user.
- **Locked photos** are detected only while their owner is logged in to Connect. Otherwise they stay visible in chats until the owner's next login.
- **Locking a photo** stops sharing it permanently. Unlocking it does not bring it back into the chat.
- **If the owner is logged out**, a revoked link remains in Immich until their next login. Connect itself stops serving it at once.
- **A crash at the wrong moment** can leave an unused link named "Immich Connect" on the sender's Shared Links page.
- **Recipients can keep what they saw**, through screenshots or saved previews.
- **During an Immich outage**, sessions cannot be rechecked and stay valid for text.

## Running it safely

Use HTTPS, set `ADDRESS_HEADER` behind a proxy, and turn off `PASSWORD_LOGIN` if everyone uses OIDC. Keep the encryption key out of the repository and out of database backups.
