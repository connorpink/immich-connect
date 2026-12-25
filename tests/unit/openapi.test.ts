import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, it } from 'vitest';
import { buildOpenApi } from '../../src/lib/server/openapi.ts';

it('documents exactly the routes that exist', () => {
  const root = 'src/routes/api/v1';
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' });
  const actual = files
    .filter((file) => file.endsWith('+server.ts'))
    .flatMap((file) => {
      const path = `/${dirname(file)}`.replaceAll('[', '{').replaceAll(']', '}');
      const source = readFileSync(join(root, file), 'utf8');
      return [...source.matchAll(/export const (GET|POST|PUT|PATCH|DELETE)\b/g)].map(
        ([, method]) => `${method} ${path}`,
      );
    });
  const documented = Object.entries(buildOpenApi().paths).flatMap(([path, methods]) =>
    Object.keys(methods).map((method) => `${method.toUpperCase()} ${path}`),
  );
  expect(documented.sort()).toEqual(actual.sort());
});
