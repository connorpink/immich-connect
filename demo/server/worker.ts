/** Runs Connect's real server in the browser, for the page that started this worker. */
import '../shims/globals.ts';
import { server } from 'connect-server';
import type { Message } from '../../src/lib/contracts.ts';
import type { Answer, Ask } from '../messages.ts';
import { answer, tellStories } from './story.ts';

const say = (message: Answer, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(message, transfer);

const started = (async () => {
  await server.init({ env: {} });
  return tellStories();
})();
started.then(
  () => say({ type: 'ready' }),
  (error) => {
    console.error(error);
    say({ type: 'failed', reason: String(error) });
  },
);

const running = new Map<number, AbortController>();

self.addEventListener('message', async ({ data }: MessageEvent<Ask>) => {
  const { id, url, method = 'GET', headers = [], body } = data;
  if (url === undefined) return running.get(id)?.abort();
  const controller = new AbortController();
  running.set(id, controller);
  try {
    const visitor = await started;
    const { signal } = controller;
    const response = await visitor.request(url, { method, headers, body, signal });
    say({ id, type: 'head', status: response.status, headers: [...response.headers] });

    const conversationId = /^\/api\/v1\/conversations\/([^/]+)\/messages$/.exec(url)?.[1];
    if (method === 'POST' && conversationId && response.ok)
      void answer(conversationId, (await response.clone().json()) as Message).catch(console.warn);

    const reader = response.body?.getReader();
    signal.addEventListener('abort', () => void reader?.cancel().catch(() => {}));
    for (;;) {
      const part = await reader?.read();
      if (!part || part.done) break;
      // Copied, because the server may still hold on to it.
      const chunk = new Uint8Array(part.value);
      say({ id, type: 'chunk', chunk }, [chunk.buffer]);
    }
  } catch (error) {
    if (!controller.signal.aborted) console.error(error);
  } finally {
    running.delete(id);
    say({ id, type: 'end' });
  }
});
