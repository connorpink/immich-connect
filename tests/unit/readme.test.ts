import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const readme = readFileSync('README.md', 'utf8');

it('shows the Compose file that is really used', () => {
  const [, shown] = /```yaml\n([\s\S]*?)```/.exec(readme)!;
  expect(shown!.trim()).toBe(readFileSync('deploy/compose.yml', 'utf8').trim());
});

it('explains only settings that the Compose file passes on', () => {
  const [, table] = /## Settings\n([\s\S]*?)\n## /.exec(readme.replace(/\nFor OIDC/, '\n## '))!;
  const rows = table!.split('\n').filter((line) => line.startsWith('| `'));
  const names = rows.flatMap((row) =>
    [...row.split('|')[1]!.matchAll(/`(\w+)`/g)].map((m) => m[1]!),
  );
  expect(names).toContain('XFF_DEPTH');
  const compose = readFileSync('deploy/compose.yml', 'utf8');
  for (const name of names) expect(compose).toContain(`      ${name}: `);
});

it('names the Immich version that the tests run against', () => {
  const [, tested] = /IMMICH_VERSION=v([\d.]+)/.exec(readFileSync('scripts/stack.sh', 'utf8'))!;
  expect(readme).toContain(`badge/Immich-${tested}-`);
  expect(readme).toMatch(new RegExp(`\\| ${tested!.replaceAll('.', '\\.')} +\\| Yes`));
});
