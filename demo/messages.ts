/** What the page and the worker say to each other. */

/** A request from the page. Without `url`, it takes back the one with this ID. */
export interface Ask {
  id: number;
  url?: string;
  method?: string;
  headers?: [string, string][];
  body?: ArrayBuffer;
}

/** The answer comes in parts, because live updates never end. */
export type Answer =
  | { id: number; type: 'head'; status: number; headers: [string, string][] }
  | { id: number; type: 'chunk'; chunk: Uint8Array<ArrayBuffer> }
  | { id: number; type: 'end' }
  | { type: 'ready' }
  | { type: 'failed'; reason: string };
