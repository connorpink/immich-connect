import type { Viewer } from '#lib/server/identity.ts';

declare global {
  namespace App {
    interface Locals {
      viewer: Viewer | null;
      requestId: string;
    }
  }
}

export {};
