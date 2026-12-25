/**
 * Starts the built app. Files with a fixed name, such as the service worker and the icons, are sent
 * without caching rules, and proxies like Cloudflare then keep old copies for hours after an update.
 * This makes them ask first. Everything that sets its own rule keeps it.
 */
import { server } from './build/index.js';

server.prependListener('request', (request, response) => {
  response.setHeader('cache-control', 'no-cache');
});
