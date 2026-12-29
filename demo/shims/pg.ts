/** Stands in for `pg`: the same few calls Connect makes, answered by Postgres in WebAssembly. */
import { PGlite } from '@electric-sql/pglite';

const parsers: Record<number, (value: string) => unknown> = {};
const types = {
  setTypeParser: (type: number, parse: (value: string) => unknown) => void (parsers[type] = parse),
};

let opened: Promise<PGlite> | undefined;
/** The one database of this visitor, in memory only. */
export const database = () => (opened ??= PGlite.create({ parsers }));

interface Result {
  command: string;
  rowCount: number;
  rows: unknown[];
}

async function run(text: string, values: unknown[] = []): Promise<Result> {
  const { rows, affectedRows } = await (await database()).query(text, values);
  const command = /^\s*(?:with\b[\s\S]*?\)\s*)?(\w+)/i.exec(text)?.[1]?.toUpperCase() ?? '';
  return { command, rowCount: affectedRows ?? rows.length, rows };
}

/** There is only one connection, so everyone waits until the one before is done with it. */
class Pool {
  private last: Promise<void> = Promise.resolve();

  on() {
    return this;
  }

  async connect() {
    const before = this.last;
    let release = () => {};
    this.last = new Promise((resolve) => (release = resolve));
    await before;
    return { query: run, release };
  }

  async end() {}
}

/** The connection that waits for live updates. */
class Client {
  private notify: (message: { channel: string; payload: string }) => void = () => {};

  on(event: string, listener: never) {
    if (event === 'notification') this.notify = listener;
    return this;
  }

  async connect() {}

  async query(text: string) {
    const channel = /^listen (\w+)$/i.exec(text)?.[1];
    if (!channel) return run(text);
    await (await database()).listen(channel, (payload) => this.notify({ channel, payload }));
  }

  async end() {}
}

export default { types, Pool, Client };
