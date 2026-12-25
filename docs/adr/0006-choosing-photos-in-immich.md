# 6. A private album hands photos from Immich to Connect

**Decision.** If the user turns it on, Connect creates an album called "Send with Connect" in their Immich. Photos added to it wait in Connect to be sent, and leave the album once sent. Connect's own picker offers only date, person and album.

**Why.** Immich already has excellent browsing and search, and rebuilding it would never end. Immich's menus cannot be extended. Its "Share" action hands over copies of files. Share links would work, but each one is public to anyone who has it and takes more steps to create. Adding to an album is quick, private and works the same in Immich's web and mobile apps.

**Photos of other people** in the album wait too, but only the chat with their owner offers them (see ADR 0009).

**Cost.** An extra album in the user's library, and switching between two apps. Connect notices new photos when it is opened or returned to, not in the background.

**Revisit** if Immich lets other apps add menu actions.
