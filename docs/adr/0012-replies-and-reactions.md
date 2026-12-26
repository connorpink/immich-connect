# 12. Replies refer to a message, and everyone has one reaction

**Decision.** A reply stores only the ID of the message it answers. The start of that message is looked up each time it is shown. Each person can have one reaction per message, from a fixed list of seven.

**Why no copy of the text.** Unsending a message then also empties every reply to it. And in a group, someone added later sees the reply but not the older message, as everywhere else.

**Why a fixed list.** Every phone can show these, screen readers get a proper name for each, and the server can check them. The list is in `contracts.ts` and can grow without a migration.

**Live updates.** An event about a changed message carries its ID, so an app fetches that one message, however old it is. Apps from before this release ignore the ID and reload the newest page.

**No notifications for reactions**, and they do not make a chat unread.
