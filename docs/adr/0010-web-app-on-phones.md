# 10. A web app instead of native apps

**Decision.** Phones use the same web app, installed from the browser. A service worker stores the app's code and an offline page, never chats, photos or pages.

**Why.** One code base serves every device, and updates arrive with the server. Native apps would need two stores, developer accounts and versions that match every self-hosted server.

**Why nothing private is stored.** Photos belong to someone else and can be unsent, and membership can end. A copy on the device would outlive both, and logging out.

**One exception** is text that was typed but not sent: see [ADR 14](0014-search-and-devices.md).

**Cost.** Chats cannot be read offline. Installing needs HTTPS, and on iOS takes a few taps by hand. Notifications pass through servers of Apple, Google or Mozilla: see [ADR 11](0011-notifications.md).

**The page stays still.** On touch devices the page itself neither zooms nor moves, as in a native app; only lists longer than their space scroll. The photo viewer has its own zoom ([ADR 13](0013-photo-viewer.md)). The cost: text cannot be enlarged by pinching. The phone's own screen zoom, under its accessibility settings, still works, and computers zoom as usual.
