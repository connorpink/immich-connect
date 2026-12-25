import type { LiveEvent } from '#lib/contracts.ts';
import { getDb } from '#lib/server/db/index.ts';
import { subscribe } from '#lib/server/events.ts';
import { authenticated } from '#lib/server/http.ts';
import { revalidate } from '#lib/server/identity.ts';

const HEARTBEAT_MS = 20_000;

/** Server-Sent Events. The heartbeat also notices sessions that were ended in Immich. */
export const GET = authenticated(async (event, viewer) => {
  let stop = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      const write = (text: string) => controller.enqueue(encoder.encode(text));
      const unsubscribe = subscribe(viewer.userId, (live: LiveEvent) =>
        write(`data: ${JSON.stringify(live)}\n\n`),
      );
      const heartbeat = setInterval(async () => {
        const valid = await revalidate(getDb(), viewer).catch(() => true);
        if (stopped) return;
        if (valid) return write(': ping\n\n');
        write('event: signed-out\ndata: {}\n\n');
        stop();
        controller.close();
      }, HEARTBEAT_MS);
      let stopped = false;
      stop = () => {
        stopped = true;
        clearInterval(heartbeat);
        unsubscribe();
      };
      write('retry: 2000\n: connected\n\n');
    },
    cancel: () => stop(),
  });
  event.request.signal.addEventListener('abort', () => stop());
  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream',
      'cache-control': 'no-store',
      'x-accel-buffering': 'no',
    },
  });
});
