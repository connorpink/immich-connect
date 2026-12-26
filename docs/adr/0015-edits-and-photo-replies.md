# 15. Editing messages, and answering one photo

**Editing.** The sender can change the text of a message at any time. It then says "Edited". The old text is not kept, just as with unsending, and nobody is notified. Photos cannot be exchanged: that would need a new share link, and unsending covers it.

**Answering one photo.** A reply can point to one photo of a message (`reply_photo`). Only the ID is stored, and only if the photo is in that message. Tapping the reply opens the photo.

**New messages.** The line above them is worked out in the app from how far the person had read. Nothing new is stored for it.

**Links** open only for `http` and `https`, in a new window that learns nothing about Connect. Connect does not fetch previews: the server would have to call any address that someone sends.

**No uploads.** Connect does not accept photos that are not in Immich yet. A chat holds references to files that Immich already stores, so sharing takes no extra space. An upload would add a second way for photos to get into the library, next to Immich's own backup, with duplicates as a likely result. The one place where a copy is made is "Save to my Immich", when someone asks for it: see [ADR 8](0008-saving-photos.md).
