import type { Viewer } from '#lib/server/identity.ts';

declare global {
  namespace App {
    interface Locals {
      /** Who is asking, or null when logged out. Set in hooks.server.ts. */
      viewer: Viewer | null;
      /** Appears in the logs and in the x-request-id header. */
      requestId: string;
    }
  }
}

export {};
