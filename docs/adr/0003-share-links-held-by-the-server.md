# 3. One private share link per photo message

**Decision.** When someone sends photos, Connect creates an Immich share link for that message. Its key stays encrypted on the server. Connect checks chat membership and streams the photo.

**Why.** Immich cannot share a photo directly with one user. Partner sharing exposes a whole timeline. Albums clutter Immich and let recipients share further. A link covers exactly the photos sent and disappears with the message.

**Cost.** Connect decides who sees shared photos, not Immich. A leaked key would work for anyone who can reach Immich. Links appear on the sender's Shared Links page. Connect must check for locked photos and deleted owners itself.

**Revisit** if Immich adds sharing with individual users. `MediaAccessStrategy` in `media.ts` is the place to add it.
