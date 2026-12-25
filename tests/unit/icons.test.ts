import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it.each([
  ['src/app.html', 2],
  ['static/manifest.webmanifest', 4],
  ['static/offline.html', 1],
  ['src/routes/login/+page.svelte', 1],
  ['README.md', 1],
])('%s shows icons that exist', (file, count) => {
  const found = readFileSync(file, 'utf8').match(/icons\/[\w/.-]+/g) ?? [];
  expect(found).toHaveLength(count);
  for (const path of found) expect(existsSync(`static/${path}`), path).toBe(true);
});
