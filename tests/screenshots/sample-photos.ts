import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import sources from './sample-photos.json' with { type: 'json' };

export type SamplePhoto = keyof typeof sources;
const FOLDER = 'dev/sample-media';

/**
 * A photo for the screenshots. All of them are in the public domain (CC0) and come from Wikimedia
 * Commons. Downloaded once, one by one because Commons refuses many requests at the same time.
 */
export async function samplePhoto(name: SamplePhoto): Promise<File> {
  const path = `${FOLDER}/${name}.jpg`;
  if (!existsSync(path)) {
    await mkdir(FOLDER, { recursive: true });
    const response = await fetch(sources[name].image, {
      headers: { 'user-agent': 'immich-connect-screenshots' },
    });
    if (!response.ok || !response.headers.get('content-type')?.startsWith('image/'))
      throw new Error(`Could not download ${sources[name].page}: ${response.status}`);
    await writeFile(path, Buffer.from(await response.arrayBuffer()));
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return new File([new Uint8Array(await readFile(path))], `${name}.jpg`, { type: 'image/jpeg' });
}
