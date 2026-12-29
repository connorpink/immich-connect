/** Address of the folder with the photos. Filled in by the build. */
declare const __PHOTOS__: string;
/** Where the demo is served, such as "/immich-connect". Filled in by the build. */
declare const __BASE__: string;

/** The built Connect server, as SvelteKit makes it. */
declare module 'connect-server' {
  import type { Server } from '@sveltejs/kit';
  export const server: Server;
}
