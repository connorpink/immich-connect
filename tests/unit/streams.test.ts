import { expect, it } from 'vitest';
import { multipart, readLines, timeOfUuid } from '../../src/lib/server/immich/v4/streams.ts';
import { newestAddedFirst } from '../../src/lib/server/outbox.ts';

const stream = (...chunks: string[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(Buffer.from(chunk, 'latin1'));
      controller.close();
    },
  });
const lines = async (...chunks: string[]) =>
  Array.fromAsync(readLines(new Response(stream(...chunks))));

it('reads lines however they are cut up', async () => {
  expect(await lines('{"a":1}\n{"b"', ':2}', '\n\n{"c":3}')).toEqual([
    '{"a":1}',
    '{"b":2}',
    '{"c":3}',
  ]);
  expect(await lines()).toEqual([]);
  // "é" split between two chunks.
  expect(await lines('caf\u00c3', '\u00a9\n')).toEqual(['café']);
});

it('reads the time from version 7 UUIDs only', () => {
  expect(timeOfUuid('019a5b3c-1234-7abc-8def-0123456789ab')).toBe(0x019a5b3c1234);
  expect(timeOfUuid('3f0b5d0e-6f3a-4f0a-9d5e-0c5f0a5d7a11')).toBeNull();
  expect(timeOfUuid('')).toBeNull();
});

it('builds a form that a real parser understands, whatever the file is called', async () => {
  const names = ['photo.jpg', 'a"b.jpg', 'x\r\ncontent-type: text/html\r\n\r\n.jpg', 'été 🏖.heic'];
  for (const fileName of names) {
    const { body, contentType } = multipart(
      { filename: 'kept', note: 'line one\r\nline two' },
      { field: 'assetData', fileName, content: stream('bytes', '\r\n--not-the-boundary') },
    );
    const form = await new Response(body, { headers: { 'content-type': contentType } }).formData();
    expect([...form.keys()]).toEqual(['filename', 'note', 'assetData']);
    expect(form.get('note')).toBe('line one\r\nline two');
    expect(await (form.get('assetData') as File).text()).toBe('bytes\r\n--not-the-boundary');
  }
});

it('sorts by when photos were added, and keeps photo order within one batch', () => {
  // Immich gives them newest photo first: a, b, c, d.
  const photos = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
  const order = (times: Record<string, number>) =>
    newestAddedFirst(photos, new Map(Object.entries(times)))
      .map(({ id }) => id)
      .join('');
  expect(order({ a: 1000, b: 9000, c: 5000, d: 13_000 })).toBe('dbca');
  // c and b were added together, a few milliseconds apart.
  expect(order({ a: 1000, b: 9000, c: 9012, d: 20_000 })).toBe('dbca');
  expect(order({})).toBe('abcd');
  expect(photos.map(({ id }) => id).join('')).toBe('abcd');
});
