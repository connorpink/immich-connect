import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const readme = readFileSync('README.md', 'utf8');

it('downloads files that exist', () => {
  const files = [...readme.matchAll(/immich-connect\/main\/(\S+)/g)].map((m) => m[1]!);
  expect(files).toEqual(['deploy/compose.yml', 'deploy/.env.example']);
  for (const file of files) expect(readFileSync(file, 'utf8')).not.toBe('');
});

it('explains every setting of the sample', () => {
  const [, table] = /## Settings\n([\s\S]*?)\n## /.exec(readme)!;
  const sample = readFileSync('deploy/.env.example', 'utf8');
  const names = [...sample.matchAll(/^(?:# )?([A-Z_]+)=/gm)].map((m) => m[1]!);
  expect(names).toContain('ADDRESS_HEADER');
  for (const name of names) expect(table).toContain(`\`${name}\``);
});

it('names the Immich version that the tests run against', () => {
  const [, tested] = /IMMICH_VERSION=v([\d.]+)/.exec(readFileSync('scripts/stack.sh', 'utf8'))!;
  expect(readme).toContain(`badge/Immich-${tested}-`);
  expect(readme).toMatch(new RegExp(`\\| ${tested!.replaceAll('.', '\\.')} +\\| Yes`));
});
