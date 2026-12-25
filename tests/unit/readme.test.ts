import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const readme = readFileSync('README.md', 'utf8');

it('shows the Compose file that is really used', () => {
  const [, shown] = /```yaml\n([\s\S]*?)```/.exec(readme)!;
  expect(shown!.trim()).toBe(readFileSync('deploy/compose.yml', 'utf8').trim());
});

it('names the Immich version that the tests run against', () => {
  const [, tested] = /IMMICH_VERSION=v([\d.]+)/.exec(readFileSync('scripts/stack.sh', 'utf8'))!;
  expect(readme).toContain(`badge/Immich-${tested}-`);
  expect(readme).toMatch(new RegExp(`\\| ${tested!.replaceAll('.', '\\.')} +\\| Yes`));
});
