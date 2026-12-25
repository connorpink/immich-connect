import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';

/** Splits a JSON lines response without loading it all. */
export async function* readLines(response: Response): AsyncGenerator<string> {
  let rest = '';
  for await (const text of response.body!.pipeThrough(new TextDecoderStream())) {
    const lines = (rest + text).split('\n');
    rest = lines.pop()!;
    for (const line of lines) if (line.trim()) yield line;
  }
  if (rest.trim()) yield rest;
}

/** The creation time inside a version 7 UUID, in milliseconds. */
export function timeOfUuid(uuid: string): number | null {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-7/i.test(uuid)) return null;
  return parseInt(uuid.slice(0, 8) + uuid.slice(9, 13), 16);
}

/** Builds a form upload whose file part is streamed. */
export function multipart(
  fields: Record<string, string>,
  file: { field: string; fileName: string; content: ReadableStream<Uint8Array> },
) {
  const boundary = `connect-${randomUUID()}`;
  // As browsers do it, so a file name can never end the header or add another one.
  const quote = (value: string) =>
    value.replaceAll('"', '%22').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  const head =
    Object.entries(fields)
      .map(
        ([name, value]) =>
          `--${boundary}\r\ncontent-disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      )
      .join('') +
    `--${boundary}\r\ncontent-disposition: form-data; name="${file.field}"; filename="${quote(file.fileName)}"\r\n` +
    `content-type: application/octet-stream\r\n\r\n`;
  const encoder = new TextEncoder();
  async function* parts() {
    yield encoder.encode(head);
    yield* file.content;
    yield encoder.encode(`\r\n--${boundary}--\r\n`);
  }
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: Readable.toWeb(Readable.from(parts())) as ReadableStream<Uint8Array>,
  };
}
