# 12. Replies refer to a message, and everyone has one reaction

**Decision.** A reply stores only the ID of the message it answers. The start of that message is looked up each time it is shown. Each person can have one reaction per message: any single emoji, with seven offered first.

**Why no copy of the text.** Unsending a message then also empties every reply to it. And in a group, someone added later sees the reply but not the older message, as everywhere else.

**Which emojis.** The server accepts exactly one emoji from the Unicode standard, so a reaction cannot carry text. The picker loads its list only when opened, from Connect itself. `scripts/emojis.ts` makes that list and leaves out the newest emojis, which older phones cannot show. Skin colors are not in the list, but typing or pasting such an emoji into the search works. Until 0.10.1 there were only the seven.

**Live updates.** An event about a changed message carries its ID, so an app fetches that one message, however old it is. Apps from before this release ignore the ID and reload the newest page.

**No notifications for reactions**, and they do not make a chat unread.
