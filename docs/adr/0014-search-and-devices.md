# 14. Search, unsent text and signed-in devices

**Search.** PostgreSQL compares the text of messages directly, without a search index or a separate service. All words must appear, in any order. It applies the same membership limits as reading: nothing from other chats or from before someone joined. For a household or a club this is fast enough; an index (`pg_trgm`) can be added later without changing the API.

**Search words are sent in the body of a request**, not in its address, because proxies often log addresses.

**Unsent text stays on the device.** This is an exception to [ADR 10](0010-web-app-on-phones.md), whose reasons do not apply: it is the person's own text, and nobody can take it back. The login page deletes it, so it goes with every way of being logged out. Photos picked but not sent are not kept. If sending was tried, the ID of that try is kept too: see [ADR 16](0016-sending-again.md).

**Devices.** People can see where they are logged in and end a login from elsewhere. That deletes it in Connect, ends the Immich session behind it and stops its notifications. An app that is open there goes to the login page within 20 seconds. Only a short name such as "Safari on iPhone" is stored, not the browser's full description or an address. An iPhone app on the home screen shows as "iPhone".

**Settings** hold everything about the account and this device: notifications, devices, logging out, and the version, address and source code of Connect. Only people who are logged in see the version, so that a stranger cannot tell which weaknesses to try.

**Cost.** Searching reads every message of a person's chats. Logins in the Immich app itself are not listed; Immich has its own list for those.
