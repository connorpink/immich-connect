# Implementation plan

## Milestones

|     | Milestone                         | Accepted when                                                                                                           | State |
| --- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ----- |
| 1   | Documentation                     | Research, design and decisions are written down                                                                         | Done  |
| 2   | Development stack and API tests   | Reset and seed are repeatable; tests confirm link creation, viewing, deletion and the known gaps                        | Done  |
| 3   | Identity                          | OIDC and password login work; a session revoked in Immich loses access within 60 seconds                                | Done  |
| 4   | Text messaging                    | Messages persist; non-members are refused                                                                               | Done  |
| 5   | Photo sharing                     | A recipient sees the photo without partner sharing; outsiders are refused; no key reaches a browser; no media is stored | Done  |
| 6   | Large libraries                   | Photos can be found by date, person and album; 500 can be sent at once; photos can be chosen in the Immich app          | Done  |
| 7   | Groups and saving                 | New and removed members see only what they should; a saved original is identical and lands in the recipient's own album | Done  |
| 8   | First deployment                  | Runs beside a real Immich over HTTPS with Authentik                                                                     | Done  |
| 9   | Friend requests                   |                                                                                                                         | Later |
| 10  | Phones                            | Installs on Android and iOS; the phone tests pass in both engines                                                       | Done  |
| 11  | Notifications                     | They reach only members who have not read the message, reveal no text, and end with the login                           | Done  |
| 13  | Replies, reactions and the viewer | Unsent and older messages stay hidden inside replies; zooming enlarges only the photo, in both engines                  | Done  |
| 12  | Finding things again              | Search and the photos of a chat show only what someone may read there; a device can be signed out from another          | Done  |
| 14  | Everyday chatting                 | Only the sender can edit; a reply opens the photo it is about; a chat opens where the new messages start                | Done  |

## Before the first deployment

- Add Connect's callback address to Immich's provider in Authentik.
- HTTPS reverse proxy, with `ADDRESS_HEADER` set and response buffering off for `/api/v1/events`.
- A backup of Connect's database, and of the encryption key separately.
- Remove an orphaned share link if Connect crashes between creating it and saving the message.

## Dependencies

Immich 4.x, PostgreSQL, Node 22.17 or newer. Main libraries: SvelteKit, Kysely, Zod and `@immich/sdk`.

## Risks

- **Immich changes its API.** Limited to one folder, but a removed feature (such as share links) would need a redesign.
- **Connect decides who sees a photo.** A bug in its membership check would expose shared photos, so every endpoint has an outsider test.
- **Session tokens are powerful.** Immich has no narrower credential that also ends on logout. See [security](security.md).

## Open questions

- Is smart search worth adding to the picker? It needs Immich's machine learning.
- Should people without an Immich account be able to log in as guests, for example through Jellyfin?
- How long should messages be kept, and should people be able to export them?
- Should someone be able to block another person before friend requests exist?
