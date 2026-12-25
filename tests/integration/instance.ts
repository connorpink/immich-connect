/** Runs a second Connect behind a proxy that can break Immich on demand. */
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { immichUrl } from './helpers.ts';
import { Client } from './people.ts';

/** Return true when the request was answered here instead of by Immich. */
export type Fault = (request: IncomingMessage, response: ServerResponse) => boolean;

export async function startProxy() {
  const target = new URL(immichUrl);
  const proxy = { url: '', fault: null as Fault | null, close: () => {} };
  const server = createServer((incoming, outgoing) => {
    if (proxy.fault?.(incoming, outgoing)) return;
    const upstream = request(
      { ...{ host: target.hostname, port: target.port }, ...pick(incoming) },
      (answer) => {
        outgoing.writeHead(answer.statusCode!, answer.headers);
        answer.pipe(outgoing);
      },
    );
    upstream.on('error', () => outgoing.destroy());
    incoming.on('error', () => upstream.destroy());
    incoming.on('close', () => !incoming.complete && upstream.destroy());
    incoming.pipe(upstream);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  proxy.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  proxy.close = () => {
    server.closeAllConnections();
    server.close();
  };
  return proxy;
}
const pick = ({ method, url, headers }: IncomingMessage) => ({ method, path: url, headers });

export const answer =
  (status: number, body: unknown = {}): Fault =>
  (_request, response) => {
    response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    return true;
  };
export const down: Fault = (request) => {
  request.socket.destroy();
  return true;
};
export const only =
  (method: string, path: RegExp, fault: Fault): Fault =>
  (request, response) =>
    request.method === method && path.test(request.url!) && fault(request, response);

/** An empty database that is dropped again afterwards. */
export async function createDatabase() {
  const url = new URL(process.env.DATABASE_URL!);
  const admin = new pg.Client({ connectionString: url.href });
  await admin.connect();
  const name = `test_${randomBytes(6).toString('hex')}`;
  await admin.query(`create database ${name}`);
  url.pathname = `/${name}`;
  return {
    url: url.href,
    drop: async () => {
      await admin.query(`drop database ${name} with (force)`);
      await admin.end();
    },
  };
}

export async function startConnect(options: {
  immichUrl: string;
  databaseUrl: string;
  env?: Record<string, string>;
  cwd?: string;
}) {
  const port = await freePort();
  const origin = options.env?.ORIGIN ?? `http://localhost:${port}`;
  const child = spawn('node', ['build'], {
    // Set by scripts/mutate.ts, to test its changed copy.
    cwd: options.cwd ?? process.env.CONNECT_BUILD,
    env: {
      PATH: process.env.PATH,
      HOST: '127.0.0.1',
      PORT: String(port),
      ORIGIN: origin,
      IMMICH_URL: options.immichUrl,
      DATABASE_URL: options.databaseUrl,
      CONNECT_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
      LOG_LEVEL: 'debug',
      LOGIN_ATTEMPTS_PER_MINUTE: '100',
      ...options.env,
    },
  });
  let logs = '';
  // Also when the tests crash, so that no process stays behind.
  const kill = () => child.kill('SIGKILL');
  process.once('exit', kill);
  child.stdout.on('data', (chunk) => (logs += chunk));
  child.stderr.on('data', (chunk) => (logs += chunk));
  const url = `http://127.0.0.1:${port}`;
  for (let attempt = 0; ; attempt++) {
    if (
      await fetch(`${url}/healthz`).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    if (attempt > 100 || child.exitCode !== null) throw new Error(`Connect did not start: ${logs}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return {
    url,
    origin,
    client: () => new Client(url, origin),
    logs: () => logs,
    stop: () =>
      new Promise<void>((resolve) => {
        process.off('exit', kill);
        child.once('exit', () => resolve());
        kill();
      }),
  };
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

export const text = (body: string) => ({ clientId: randomUUID(), body });
