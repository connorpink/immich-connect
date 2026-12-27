/**
 * Tests the tests. Removes one protection at a time from a temporary copy of Connect, runs the
 * tests that should notice, and fails if they still pass. Run through scripts/stack.sh mutate.
 */
import { execFile } from 'node:child_process';
import { rmSync } from 'node:fs';
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDatabase, startConnect } from '../tests/integration/instance.ts';

interface Mutation {
  name: string;
  file: string;
  find: string;
  replace: string;
  tests: string;
}

const S = 'src/lib/server';
const mutations: Mutation[] = [
  {
    name: 'every IPv6 address gets login attempts of its own',
    file: `${S}/http.ts`,
    find: `return network(event.getClientAddress());`,
    replace: 'return event.getClientAddress();',
    tests: 'resilience',
  },
  {
    name: 'anyone counts as a member of a chat',
    file: `${S}/membership.ts`,
    find: `.where('user_id', '=', viewer.userId)`,
    replace: '',
    tests: 'access',
  },
  {
    name: 'anyone may open a photo',
    file: `${S}/media.ts`,
    find: `.on('member.user_id', '=', viewer.userId)`,
    replace: '',
    tests: 'access',
  },
  {
    name: 'new members see old photos',
    file: `${S}/media.ts`,
    find: `.onRef('member.joined_seq', '<', 'messages.seq')`,
    replace: '',
    tests: 'groups',
  },
  {
    name: 'new members see old messages',
    file: `${S}/messages.ts`,
    find: `.where('seq', '>', joined_seq)`,
    replace: '',
    tests: 'groups',
  },
  {
    name: 'any member may remove others',
    file: `${S}/groups.ts`,
    find: `if (!leaving && group.owner_id !== viewer.userId)`,
    replace: 'if (false)',
    tests: 'groups',
  },
  {
    name: 'a changed message counts as the one sent before',
    file: `${S}/messages.ts`,
    find: `if (onlyText && row.body === input.body) return sent;`,
    replace: 'return sent;',
    tests: 'retries',
  },
  {
    name: 'other photos count as a change of text',
    file: `${S}/messages.ts`,
    find: `assets.map((asset) => asset.immich_asset_id).join() === input.assetIds.join() &&`,
    replace: '',
    tests: 'retries',
  },
  {
    name: 'group changes and sending are not serialized',
    file: `${S}/membership.ts`,
    find: `.forUpdate()`,
    replace: '',
    tests: 'groups',
  },
  {
    name: 'saving ignores the choice of the sender',
    file: `${S}/media.ts`,
    find: `if (!sentByMe && !photo.allow_save)`,
    replace: 'if (false)',
    tests: 'save',
  },
  {
    name: 'zooming in reveals originals that may not be saved',
    file: `${S}/media.ts`,
    find: `own || photo.allow_save || photo.credential.type === 'session'`,
    replace: 'true',
    tests: 'save',
  },
  {
    name: 'my own photo leaves the trash for an album',
    file: `${S}/media.ts`,
    find: `if (asset?.trashed) return 'trashed';
    if (!asset?.shareable) throw unavailable();`,
    replace: 'if (!asset) throw unavailable();',
    tests: 'save',
  },
  {
    name: 'replies show new members an old message',
    file: `${S}/messages.ts`,
    find: `.onRef('member.joined_seq', '<', 'quoted.seq')`,
    replace: '',
    tests: 'replies',
  },
  {
    name: 'new members can open and react to old messages',
    file: `${S}/messages.ts`,
    find: `if (message.seq <= joined_seq) throw notFound('Message');`,
    replace: '',
    tests: 'replies',
  },
  {
    name: 'replies can quote another chat',
    file: `${S}/messages.ts`,
    find: `requireMessage(db, viewer, input.replyTo, conversationId)`,
    replace: 'requireMessage(db, viewer, input.replyTo)',
    tests: 'replies',
  },
  {
    name: 'replies keep the text of an unsent message',
    file: `${S}/messages.ts`,
    find: `const unsent = message.deleted_at !== null;`,
    replace: 'const unsent = false;',
    tests: 'replies',
  },
  {
    name: 'searching finds messages of other chats',
    file: `${S}/messages.ts`,
    find: `.on('me.user_id', '=', viewer.userId)`,
    replace: '',
    tests: 'search',
  },
  {
    name: 'new members find old messages',
    file: `${S}/messages.ts`,
    find: `.onRef('me.joined_seq', '<', 'messages.seq')`,
    replace: '',
    tests: 'search',
  },
  {
    name: 'searching finds text that has a special meaning in patterns',
    file: `${S}/messages.ts`,
    find: `word.replace(/[\\\\%_]/g, '\\\\$&')`,
    replace: 'word',
    tests: 'search',
  },
  {
    name: 'the photos of a chat include those from before someone joined',
    file: `${S}/messages.ts`,
    find: `.where('messages.seq', '>', joinedSeq)`,
    replace: '',
    tests: 'search',
  },
  {
    name: 'anyone may sign out any device',
    file: `${S}/identity.ts`,
    find: `.where('id', '=', sessionId)
    .where('user_id', '=', viewer.userId)`,
    replace: `.where('id', '=', sessionId)`,
    tests: 'devices',
  },
  {
    name: 'a signed-out device keeps its live connection',
    file: `${S}/identity.ts`,
    find: `if (numUpdatedRows === 0n) return false;`,
    replace: '',
    tests: 'resilience',
  },
  {
    name: 'anyone may edit any message',
    file: `${S}/messages.ts`,
    find: `.where('sender_id', '=', viewer.userId)
    .where('deleted_at', 'is', null)
    .where('notice', 'is', null)
    .executeTakeFirst();
  if (edited`,
    replace: `.where('deleted_at', 'is', null)
    .where('notice', 'is', null)
    .executeTakeFirst();
  if (edited`,
    tests: 'edits',
  },
  {
    name: 'an unsent message can be edited',
    file: `${S}/messages.ts`,
    find: `.where('sender_id', '=', viewer.userId)
    .where('deleted_at', 'is', null)
    .where('notice', 'is', null)
    .executeTakeFirst();
  if (edited`,
    replace: `.where('sender_id', '=', viewer.userId)
    .where('notice', 'is', null)
    .executeTakeFirst();
  if (edited`,
    tests: 'edits',
  },
  {
    name: 'a reply can point to a photo of another message',
    file: `${S}/messages.ts`,
    find: `input.replyPhoto && !(await hasPhoto(db, input.replyTo, input.replyPhoto))`,
    replace: 'false',
    tests: 'edits',
  },
  {
    name: 'photos of others can be shared',
    file: `${S}/media.ts`,
    find: `[sender, other].find((person) => person?.immichUserId === asset?.ownerId)`,
    replace: '[sender, other].find((person) => person?.immichUserId === asset?.ownerId) ?? sender',
    tests: 'partner',
  },
  {
    name: 'photos of a partner can be sent to a group',
    file: `${S}/messages.ts`,
    find: `kind === 'direct' && input.assetIds.length`,
    replace: 'input.assetIds.length',
    tests: 'partner',
  },
  {
    name: 'photos of a partner do not use the access of the viewer',
    file: `${S}/media.ts`,
    find: `if (photo.owner_id !== photo.sender_id) {`,
    replace: 'if (false) {',
    tests: 'partner shared-album',
  },
  {
    name: 'photos in the trash can be shared',
    file: `${S}/media.ts`,
    find: `|| !asset.shareable`,
    replace: '',
    tests: 'partner',
  },
  {
    name: 'anyone may unsend any message',
    file: `${S}/messages.ts`,
    find: `.where('sender_id', '=', viewer.userId)
    .where('deleted_at', 'is', null)
    .where('notice', 'is', null)
    .returning(`,
    replace: `.where('deleted_at', 'is', null)
    .where('notice', 'is', null)
    .returning(`,
    tests: 'access',
  },
  {
    name: 'unsending leaves the photo available',
    file: `${S}/messages.ts`,
    find: `await revokeMessageMedia(db, messageId);`,
    replace: '',
    tests: 'photos',
  },
  {
    name: 'requests from other sites are accepted',
    file: 'src/hooks.server.ts',
    find: `if (origin) return origin !== getConfig().ORIGIN;`,
    replace: 'if (origin) return false;',
    tests: 'chat',
  },
  {
    name: 'locked photos stay visible',
    file: `${S}/media.ts`,
    find: `if (locked.length === 0) return [];`,
    replace: 'return [];',
    tests: 'photos',
  },
  {
    name: 'photos of deleted users stay visible',
    file: `${S}/media.ts`,
    find: `const active = await`,
    replace: 'const active = true || await',
    tests: 'revocation',
  },
  {
    name: 'sessions ended in Immich keep working',
    file: `${S}/identity.ts`,
    find: `error instanceof ImmichError && error.reason === 'unauthorized'`,
    replace: 'false',
    tests: 'revocation',
  },
  {
    name: 'videos are played as originals without permission',
    file: `${S}/media.ts`,
    find: `if (variant === 'video' && !mayHaveOriginal) {`,
    replace: 'if (false) {',
    tests: 'videos',
  },
  {
    name: 'videos count as converted when their owner is away',
    file: `${S}/media.ts`,
    find: `if (converted === null)
    throw`,
    replace: `if (converted === null) return;
  if (false)
    throw`,
    tests: 'videos',
  },
  {
    name: 'only the latest login of an owner is asked about locked photos',
    file: `${S}/identity.ts`,
    find: `if (!(error instanceof ImmichError) || error.reason !== 'unauthorized') throw error;`,
    replace: 'return null;',
    tests: 'sessions',
  },
  {
    name: 'logins that ran out stay open in Immich',
    file: `${S}/login.ts`,
    find: `await endExpiredSessions(db);`,
    replace: '',
    tests: 'sessions',
  },
  {
    name: 'notifications go to any address a browser names',
    file: `${S}/push.ts`,
    find: `if (!isPushService(endpoint)) {`,
    replace: 'if (false) {',
    tests: 'push',
  },
  {
    name: 'push services can redirect the server',
    file: `${S}/push.ts`,
    find: `redirect: 'error'`,
    replace: `redirect: 'follow'`,
    tests: 'push',
  },
  {
    name: 'muted chats still notify',
    file: `${S}/push.ts`,
    find: `.where('member.muted', '=', false)`,
    replace: '',
    tests: 'push',
  },
  {
    name: 'notifications continue after the session ended in Immich',
    file: `${S}/push.ts`,
    find: `if (!(await viewerOfSession(db, device.session_id))) return;`,
    replace: '',
    tests: 'push',
  },
  {
    name: 'a device keeps the notifications of whoever used it before',
    file: `${S}/push.ts`,
    find: `await trx
      .deleteFrom('push_subscriptions')
      .where('endpoint', '=', endpoint)
      .where('session_id', '<>', viewer.sessionId)
      .execute();`,
    replace: `if (await trx.selectFrom('push_subscriptions').select('endpoint')
      .where('endpoint', '=', endpoint).executeTakeFirst()) return;`,
    tests: 'push',
  },
];

const run = (command: string, args: string[], cwd: string, env = process.env) =>
  new Promise<{ ok: boolean; output: string }>((resolve) =>
    execFile(command, args, { cwd, env, maxBuffer: 1 << 26 }, (error, stdout, stderr) =>
      resolve({ ok: !error, output: stdout + stderr }),
    ),
  );

/** Returns what is wrong, or null when the tests noticed the missing protection. */
async function check(mutation: Mutation | null, tests: string): Promise<string | null> {
  const root = process.cwd();
  const copy = await mkdtemp(join(tmpdir(), 'connect-mutation-'));
  copies.add(copy);
  const database = await createDatabase();
  let connect: Awaited<ReturnType<typeof startConnect>> | undefined;
  try {
    for (const path of ['src', 'static', 'package.json', 'tsconfig.json', 'vite.config.ts'])
      await cp(join(root, path), join(copy, path), { recursive: true });
    await symlink(join(root, 'node_modules'), join(copy, 'node_modules'));
    if (mutation) {
      const file = join(copy, mutation.file);
      const source = await readFile(file, 'utf8');
      if (source.split(mutation.find).length !== 2)
        return 'the code to remove was not found exactly once: update scripts/mutate.ts';
      await writeFile(
        file,
        source.replace(mutation.find, () => mutation.replace),
      );
    }
    const build = await run('node_modules/.bin/vite', ['build'], copy);
    if (!build.ok) return `does not build: ${build.output.slice(-500)}`;
    connect = await startConnect({
      immichUrl: process.env.IMMICH_URL!,
      databaseUrl: database.url,
      cwd: copy,
      // As in dev/compose.yml: tests register devices, but nothing is sent to a real service.
      env: { PUSH_HOSTS: 'push.invalid' },
    });
    const files = tests.split(' ').map((name) => `tests/integration/${name}.test.ts`);
    const result = await run(
      'node_modules/.bin/vitest',
      ['run', '--project', 'integration', '--bail', '1', ...files],
      root,
      {
        ...process.env,
        ORIGIN: connect.origin,
        DATABASE_URL: database.url,
        CONNECT_BUILD: copy,
      },
    );
    if (!/Tests +.*\d+ (passed|failed)/.test(result.output))
      return `the tests did not run: ${result.output.slice(-500)}`;
    if (mutation) {
      if (result.ok) return 'NOT NOTICED by the tests';
      // A test that merely ran out of time proves nothing.
      if (result.output.includes('Test timed out'))
        return `timed out: ${result.output.slice(-800)}`;
      console.log(`  ${mutation.name}: noticed by "${/FAIL +(.+)/.exec(result.output)?.[1]}"`);
      return null;
    }
    return result.ok ? null : `fails without any change: ${result.output.slice(-1500)}`;
  } finally {
    await connect?.stop();
    await database.drop();
    await rm(copy, { recursive: true });
    copies.delete(copy);
  }
}

// Also ends the Connect processes, through the exit handler in instance.ts.
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit(1));
const copies = new Set<string>();
process.on('exit', () => {
  for (const copy of copies) rmSync(copy, { recursive: true, force: true });
});

// These wait for real recheck intervals, so they start first.
const SLOW = ['photos', 'revocation', 'push', 'resilience'];
const isSlow = (tests: string) => SLOW.some((name) => tests.includes(name));

// First the unchanged app, because a test that always fails would seem to notice everything.
// Words after the command pick some of them by name, or by the tests that should notice.
const wanted = process.argv.slice(2);
const chosen = mutations.filter(
  ({ name, tests }) => !wanted.length || wanted.some((word) => `${name} ${tests}`.includes(word)),
);
const all = [...new Set(chosen.map((mutation) => mutation.tests))].join(' ');
const jobs: [string, () => Promise<string | null>][] = [
  ['nothing removed: tests pass', () => check(null, all)],
  ...chosen
    .toSorted((a, b) => Number(isSlow(b.tests)) - Number(isSlow(a.tests)))
    .map(
      (mutation) => [mutation.name, () => check(mutation, mutation.tests)] as (typeof jobs)[number],
    ),
];
let failed = false;
const worker = async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const problem = await job[1]();
    console.log(`${problem ? '✘' : '✓'} ${job[0]}${problem ? `: ${problem}` : ''}`);
    failed ||= problem !== null;
  }
};
await Promise.all(Array.from({ length: 5 }, worker));
process.exit(failed ? 1 : 0);
