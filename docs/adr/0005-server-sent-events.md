# 5. Server-Sent Events for live updates

**Decision.** The server pushes events with SSE, and clients send with normal requests. Events carry IDs only.

**Why.** SvelteKit needs no custom server for it, browsers reconnect by themselves, and all content still passes the normal access checks.

**Cost.** One direction only. Frequent client signals, such as typing indicators, would need extra requests or WebSockets.
