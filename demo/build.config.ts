/** Builds the demo: `pnpm demo`. See demo/README.md. */
import { fileURLToPath } from 'node:url';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, type Plugin } from 'vite';
import demo from './adapter.ts';

/** Puts the imitation in place of Immich. Everything else of the server stays as it is. */
const fakeImmich: Plugin = {
  name: 'fake-immich',
  enforce: 'pre',
  resolveId(source, importer) {
    if (/(^|\/)immich\/index\.ts$/.test(source) && importer?.includes('/src/'))
      return fileURLToPath(new URL('immich.ts', import.meta.url));
  },
};

export default defineConfig({
  plugins: [
    fakeImmich,
    sveltekit({
      compilerOptions: { runes: true },
      adapter: demo('demo-build'),
      outDir: '.svelte-kit/demo',
      paths: { base: '/immich-connect' },
      serviceWorker: { register: false },
    }),
  ],
});
