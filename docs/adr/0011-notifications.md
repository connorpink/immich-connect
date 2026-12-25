# 11. Notifications say only who wrote

**Decision.** Notifications use Web Push. They name the sender, or the group, and never contain message text or photos. Each device turns them on for itself, and a registration belongs to one login.

**Why Web Push.** It is the only way to reach a web app that is closed, on iOS too. It needs no account with Apple or Google, only a key pair that Connect creates.

**Why no text.** The contents are encrypted for the device, so push services cannot read them. But they appear on locked screens, stay there after a message was unsent, and would be the only messages kept on a device (see [ADR 10](0010-web-app-on-phones.md)).

**Why a pause.** Connect waits three seconds and then notifies only people who have not read the message. That covers everyone who has the chat open, on any device, without tracking who is looking at what.

**Why a list of push services.** The browser tells the server which address to call. Without a list, anyone who can log in could make the server call machines on its own network. `PUSH_HOSTS` changes it.

**Cost.** The push service learns which server sends something to a device, and when. A message sent within three seconds of a restart causes no notification. Failed deliveries are not retried.
