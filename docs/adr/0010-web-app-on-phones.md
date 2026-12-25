# 10. A web app instead of native apps

**Decision.** Phones use the same web app, installed from the browser. A service worker stores the app's code and an offline page, never chats, photos or pages.

**Why.** One code base serves every device, and updates arrive with the server. Native apps would need two stores, developer accounts and versions that match every self-hosted server.

**Why nothing private is stored.** Photos belong to someone else and can be unsent, and membership can end. A copy on the device would outlive both, and logging out.

**Cost.** Chats cannot be read offline. Installing needs HTTPS, and on iOS takes a few taps by hand. Notifications need Web Push, which is not built yet: it sends through servers of Apple, Google or Mozilla, so messages would have to stay out of the notification or be encrypted.
