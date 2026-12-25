import js from '@eslint/js';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';
import ts from 'typescript-eslint';

export default ts.config(
  { ignores: ['build/', '.svelte-kit/', 'test-results/', 'playwright-report/'] },
  js.configs.recommended,
  ...ts.configs.recommended,
  ...svelte.configs.recommended,
  { languageOptions: { globals: { ...globals.browser, ...globals.node } } },
  {
    files: ['**/*.svelte', '**/*.svelte.ts'],
    languageOptions: { parserOptions: { parser: ts.parser } },
    rules: { 'svelte/no-navigation-without-resolve': 'off' },
  },
  {
    // The one rule that keeps Immich API changes contained: see docs/adr/0002.
    files: ['src/**'],
    ignores: ['src/lib/server/immich/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [{ name: '@immich/sdk', message: 'Use the ImmichGateway instead.' }],
          patterns: [
            { group: ['**/immich/v*/**'], message: 'Adapters are private. Use the ImmichGateway.' },
          ],
        },
      ],
    },
  },
);
