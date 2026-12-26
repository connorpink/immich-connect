# 8. Saving copies the original into the recipient's Immich

**Decision.** A recipient can save a shared photo to their own library, and to one of their albums, if the sender allowed it for that message. Connect streams the original from the sender's share link into an upload made with the recipient's own session. Connect keeps nothing.

**Why.** Immich does not let users put someone else's photo in their own album without a shared album or partner sharing. A copy also survives when the sender unsends the message or deletes the photo. Immich compares checksums, so a photo the recipient already has is not stored twice.

**Edited photos.** A photo that was cropped or turned in Immich is shown, sent and saved that way. What was cropped away stays with its owner.

**The sender decides**, because an original contains its location and camera details, while the previews shown in a chat do not. The choice is made when sending. It is on by default and remembered per browser.

**Videos.** Immich plays the original of a video it did not have to convert, with its location. Without permission to save, Connect plays only converted copies, and refuses to send a video that has none. Removing the details from the original on the way was the alternative: it would keep such videos playable, but needs a parser for every video format, and an overlooked field would leak silently.

**Cost.** Copies use the recipient's storage quota. Links for such messages must allow downloads and metadata, so a leaked key would reveal more. Only the still image of a live or motion photo is copied.

**Revisit** if Immich lets users reference each other's photos.

**Photos I sent.** My own photo is in my library already, so it only joins the album I choose. A photo of the other person that I sent back to them (see [ADR 9](0009-photos-of-a-partner.md)) is copied like any other. Its owner is not asked: Immich lets a partner or album member download the original anyway, and Connect uses that person's own Immich session, so Immich decides each time. Immich could add a partner's photo to an album without a copy, but not one from a shared album, and it would vanish when the sharing ends.
