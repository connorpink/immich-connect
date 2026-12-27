# Security

Connect is **not** end-to-end encrypted. The server's operator can read messages.

## What is protected, and how

| Threat                       | Protection                                                                                                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reading other people's chats | One membership check used by every operation. Outsiders get the same "not found" as for a chat that does not exist                                                              |
| Guessed photo IDs            | Photos open by Connect's own ID and only for members. Immich IDs do not work there                                                                                              |
| Impersonation                | The sender comes from the session, never from the request                                                                                                                       |
| Sharing someone else's photo | Immich must confirm that the sender owns it. The one exception: a photo may be sent back to its owner in a direct chat                                                          |
| Late arrivals in a group     | New members, and people who return, see only what is sent after they join. A reply does not show them an older message                                                          |
| Unwanted copies              | Originals, also for zooming in, are available only if the sender allowed saving for that message. Otherwise the link itself refuses them. Videos need an extra check, see below |
| Stolen database              | Immich tokens and link keys are encrypted (AES-256-GCM) with a key kept outside it. Cookies are stored as hashes. Message text is **not** encrypted                             |
| Stolen cookie                | `HttpOnly`, `SameSite=Lax`; with HTTPS also `Secure` and `__Host-`. It never contains the Immich token                                                                          |
| Lost device                  | Any login can be ended from another device, in Immich too. Unsent text is deleted there as soon as the app is open and online                                                   |
| Requests from other sites    | Every write checks the `Origin` header                                                                                                                                          |
| Script injection             | Text is always escaped, and a content security policy blocks foreign scripts                                                                                                    |
| Flooding                     | Messages, reactions, searches, saving and changes to groups are limited per person                                                                                              |
| Password guessing            | Login attempts are limited per address, or per /64 network with IPv6. See known limits                                                                                          |
| Notifications                | Encrypted for the device, and without message text. Sent only to known push services, so nobody can make the server call other addresses                                        |
| Leaks through logs           | Secrets, message text and email addresses are not logged. Fields with secret-like names are blanked                                                                             |

Immich passwords are passed to Immich and never stored. Connect never uses an administrator account.

## What Connect may do in Immich

An Immich session token allows everything its user can do. Connect therefore checks each request against a fixed list (`immich/v4/allowed.ts`) before sending it. Nothing on that list can delete, trash, edit or replace a photo, or delete an album. `data-safety.test.ts` uses every feature and compares the libraries before and after.

Connect changes a user's Immich library only in these ways:

- It creates and deletes its own share links.
- If the user turns it on, it creates the "Send with Connect" album and takes sent photos out of it. That includes photos of others that the user put there.
- When the user saves a photo, it uploads a copy, and can create an album or add to one the user owns. A photo that is already theirs only joins the album.

## Photos of a partner or from a shared album

These can be sent only to the person who owns them, in a direct chat. Both people can already see such a photo in Immich, so Connect creates no share link and opens it with each viewer's own Immich session. Immich then decides every time. The sender can also save a copy of it, as Immich lets them download it anyway. Groups are excluded, even with only the owner in them.

## Videos without permission to save

For a video that every browser can play, Immich makes no copy and plays the original, which can contain the location. The link allows that even when it refuses originals. Without permission to save, Connect therefore plays only a copy that Immich converted, which has no such details:

- Sending fails with an explanation if Immich has only the original. The sender can allow saving, or let Immich convert all videos (Administration → Settings → Video Transcoding).
- Each time someone plays such a video, Connect asks Immich as its owner whether there is a copy, and compares the size of the file with that of the original. If in doubt, it refuses. This also covers videos sent with older versions.
- Only the owner can ask that. If they have no working login in Connect, the video plays again after their next one.

## When access ends

| Event                                                      | Effect                                                                                                           |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Login ran out after 30 days                                | At once in Connect. In Immich at the next login of anyone                                                        |
| Logout                                                     | At once, in Connect and Immich                                                                                   |
| Session ended in Immich, password changed, account deleted | Within about 30 seconds, plus up to 20 for an open live connection                                               |
| Notifications turned off, or logged out                    | At once. After a session ended in Immich, within about 30 seconds                                                |
| Message unsent                                             | At once. The Immich link is deleted too, and replies no longer show it. Copies that recipients saved stay theirs |
| Removed from a group, or left it                           | At once. When the last member leaves, all links of the group are deleted                                         |
| Link deleted in Immich                                     | At once                                                                                                          |
| Partner sharing ended, or left the shared album            | At once, for photos sent back to their owner. The owner still sees them                                          |
| Photo locked, or its owner deleted                         | Within about 30 seconds of someone opening it                                                                    |

Browsers may keep a photo they already showed for up to 5 minutes.

## Known limits

- **A leaked link key** works for anyone who can reach Immich, until the link is deleted. That is why keys stay on the server. Links have no password, because it would have to be stored beside the key.
- **Password guessing from many addresses** is not stopped: the limit counts per address, not per account. A limit per account would let anyone lock others out. Immich's own login page accepts passwords too, so what helps is turning passwords off in both, or strong ones.
- **Immich session tokens have full account access.** Someone who takes over the running Connect server could act as any logged-in user, because the list of allowed requests is part of Connect itself.
- **Locked photos** are detected only while their owner has a login in Connect that Immich still accepts. Otherwise they stay visible in chats until the owner's next login.
- **Locking a photo** stops sharing it permanently. Unlocking it does not bring it back into the chat.
- **If the owner is logged out**, a revoked link remains in Immich until their next login. Connect itself stops serving it at once.
- **A crash at the wrong moment** can leave an unused link named "Immich Connect" on the sender's Shared Links page.
- **Recipients can keep what they saw**, through screenshots or saved previews, even when saving is off.
- **Saved originals include location and camera details.** The sender is told so next to the switch, which is on by default.
- **Anyone can be added to a group** by someone who can find them. They can leave, but not refuse.
- **Push services** see which server notifies a device, and when. A notification that already arrived stays on the screen after its message is unsent.
- **During an Immich outage**, sessions cannot be rechecked and stay valid for text.

## Running it safely

The service worker stores only the app's own code and an offline page. Chats, photos and pages are never kept on the device, so logging out or losing access leaves nothing behind there.

Use HTTPS and set `ADDRESS_HEADER` behind a proxy. If everyone uses OIDC, turn off password login in Immich (Administration → Settings → Authentication); Connect follows. `PASSWORD_LOGIN=false` turns it off in Connect alone. As long as either accepts passwords, a second factor at the OIDC provider can be bypassed with an Immich password. Let the proxy send `Strict-Transport-Security`; Connect does not, because that would affect everything else on the same host name. Keep the encryption key out of the repository and out of database backups. Changing it ends all logins and makes photos shared so far unavailable; messages stay.
