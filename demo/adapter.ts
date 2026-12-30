/** Turns the built app into a static site: the client as it is, and the server as a web worker. */
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Adapter } from '@sveltejs/kit';
import { build, type InlineConfig } from 'vite';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** Browser versions of what the server gets from Node. */
const alias = [
  { find: /^pg$/, replacement: here('shims/pg.ts') },
  { find: /^web-push$/, replacement: here('shims/web-push.ts') },
  { find: /^(node:)?crypto$/, replacement: here('shims/crypto.ts') },
  { find: /^(node:)?net$/, replacement: here('shims/net.ts') },
  { find: /^node:async_hooks$/, replacement: here('shims/none.ts') },
  { find: /^(node:)?buffer$/, replacement: here('../node_modules/buffer/index.js') },
];

/** `out` becomes the root of the site, which is served under `paths.base`. */
export default function demo(out: string): Adapter {
  return {
    name: 'connect-demo',
    async adapt(builder) {
      const { base } = builder.config.paths;
      rmSync(out, { recursive: true, force: true });
      builder.writeClient(out);
      // The demo has a service worker of its own.
      rmSync(`${out}/service-worker.js`, { force: true });
      const server = `${builder.getServerDirectory()}/demo-server.js`;
      builder.generateServerInstance(server);

      const bundle = (options: InlineConfig['build'], more: InlineConfig = {}) =>
        build({
          configFile: false,
          publicDir: false,
          logLevel: 'warn',
          define: {
            __BASE__: JSON.stringify(base),
            __PHOTOS__: JSON.stringify(`${base}/photos`),
            // Vite would put an empty object here.
            'process.env': 'globalThis.process.env',
          },
          ...more,
          build: { outDir: out, emptyOutDir: false, target: 'es2023', ...options },
        });
      const script = (input: string, file: string) =>
        bundle({
          rollupOptions: { input: here(input), output: { format: 'iife', entryFileNames: file } },
        });
      await script('page/boot.ts', 'demo/boot.js');
      await script('page/sw.ts', 'demo-sw.js');
      await bundle(
        {
          assetsDir: 'demo',
          chunkSizeWarningLimit: 5000,
          modulePreload: false,
          rollupOptions: {
            input: here('server/worker.ts'),
            output: {
              format: 'es',
              entryFileNames: 'demo/worker.js',
              // One file: Safari 26 runs a worker's file again when another file imports it, and then
              // two servers mix up their logins.
              codeSplitting: false,
            },
          },
        },
        {
          base: `${base}/`,
          resolve: {
            alias: [...alias, { find: 'connect-server', replacement: server }],
            // Without "browser": this is still the server, and its libraries must know that.
            conditions: ['module', 'import', 'production'],
          },
        },
      );

      mkdirSync(`${out}/photos`);
      cpSync(here('photos'), `${out}/photos`, { recursive: true });
      const page = readFileSync(here('page/index.html'), 'utf8').replaceAll('%base%', base);
      // Addresses of chats lead to no file, and GitHub Pages answers those with 404.html.
      for (const name of ['index.html', '404.html']) writeFileSync(`${out}/${name}`, page);
      writeFileSync(`${out}/.nojekyll`, '');
    },
  };
}
