/** Fills the empty database through Connect's own API, and lets the family answer the visitor. */
import type { Conversation, Message } from '../../src/lib/contracts.ts';
import { ANSWERS, personId, photoId, STORIES, VISITOR, type PersonName } from '../family.ts';
import { database } from '../shims/pg.ts';
import { Browser } from './client.ts';

const people = new Map<PersonName, Browser>();

async function login(name: PersonName, userAgent?: string): Promise<Browser> {
  const browser = new Browser(userAgent);
  await browser.call('/auth/login', 'POST', { email: name, password: 'demo' });
  return browser;
}

const PHONE = 'Mozilla/5.0 (iPhone) Version/26.0 Safari/604.1';

/** Tells every story, oldest first. Returns the visitor's browser. */
export async function tellStories(): Promise<Browser> {
  // A second device, for the list in the settings.
  await login(VISITOR, PHONE);
  for (const name of ['Maya', 'Theo', 'Nora', 'Grandpa', 'Iris'] as const)
    people.set(name, await login(name));
  const visitor = people.get(VISITOR)!;

  for (const story of STORIES) {
    const ids = story.with.map(personId);
    const { id } = story.title
      ? await visitor.call('/groups', 'POST', { title: story.title, immichUserIds: ids })
      : await visitor.call('/conversations', 'POST', { immichUserId: ids[0] });
    const sent: Message[] = [];
    for (const line of story.lines) {
      const quoted = line.replyTo && sent.at(-line.replyTo);
      const message: Message = await people
        .get(line.from)!
        .call(`/conversations/${id}/messages`, 'POST', {
          clientId: crypto.randomUUID(),
          body: line.body,
          assetIds: line.photos?.map(photoId),
          allowSave: true,
          ...(quoted ? { replyTo: quoted.id } : {}),
          ...(quoted && line.replyPhoto !== undefined
            ? { replyPhoto: quoted.photos[line.replyPhoto]!.id }
            : {}),
        });
      sent.push(message);
      for (const [name, emoji] of Object.entries(line.reactions ?? {}))
        await people
          .get(name as PersonName)!
          .call(`/messages/${message.id}/reaction`, 'PUT', { emoji });
    }
    const { seq } = sent.at(-1)!;
    for (const name of [...story.with, ...(story.read ? [VISITOR] : [])])
      await people.get(name)!.call(`/conversations/${id}/read`, 'POST', { seq });
    // The API can only send now, so the past is written afterwards.
    await (
      await database()
    ).query(
      `update messages set created_at = now() - $2::float8 * interval '1 hour' - interval '7 minutes' *
        ((select max(seq) from messages where conversation_id = $1) - seq)
       where conversation_id = $1`,
      [id, story.hoursAgo],
    );
  }
  return visitor;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const turns = { text: 0, photos: 0 };
const busy = new Set<string>();

/** Someone in the chat reads the visitor's message and answers. One answer at a time per chat. */
export async function answer(conversationId: string, message: Message) {
  if (busy.has(conversationId)) return;
  busy.add(conversationId);
  try {
    const { conversations } = (await people.get(VISITOR)!.call('/conversations')) as {
      conversations: Conversation[];
    };
    const others = conversations
      .find(({ id }) => id === conversationId)
      ?.members.map(({ name }) => name as PersonName)
      .filter((name) => name !== VISITOR);
    if (!others?.length) return;
    await wait(1200);
    for (const name of others)
      await people
        .get(name)!
        .call(`/conversations/${conversationId}/read`, 'POST', { seq: message.seq });
    const writer = people.get(others[Math.floor(Math.random() * others.length)]!)!;
    const kind = message.photoCount ? 'photos' : 'text';
    if (kind === 'photos') {
      await wait(800);
      await writer.call(`/messages/${message.id}/reaction`, 'PUT', { emoji: '❤️' });
    }
    await wait(2000);
    await writer.call(`/conversations/${conversationId}/messages`, 'POST', {
      clientId: crypto.randomUUID(),
      body: ANSWERS[kind][turns[kind]++ % ANSWERS[kind].length],
    });
  } finally {
    busy.delete(conversationId);
  }
}
