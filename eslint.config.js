// @ts-check
import js from '@eslint/js';
import playwright from 'eslint-plugin-playwright';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  // .github/scripts is shared with the app repositories (copied from them, linted there).
  {
    ignores: [
      'node_modules',
      'test-results',
      'playwright-report',
      'blob-report',
      '.apps',
      '.github/scripts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ['eslint.config.js', 'scripts/*.mjs'] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    files: ['tests/**/*.ts'],
    ...playwright.configs['flat/recommended'],
    rules: {
      ...playwright.configs['flat/recommended'].rules,
      // Waits are expect(...) polls, never fixed sleeps.
      'playwright/no-wait-for-timeout': 'error',
      'playwright/no-force-option': 'error',
      'playwright/no-skipped-test': 'error',
      'playwright/no-focused-test': 'error',
      // Steps use page objects whose expect…() methods assert inside.
      'playwright/expect-expect': [
        'error',
        {
          // nextError/nextState (src/api/socket.ts) fail the test when the message doesn't come.
          assertFunctionPatterns: [
            '^expect',
            String.raw`\.expect\w*$`,
            String.raw`next(Error|State)$`,
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.js', '**/*.mjs'],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: { globals: { process: 'readonly', console: 'readonly', URL: 'readonly' } },
  },
);
