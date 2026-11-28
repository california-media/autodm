import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import tseslint from 'typescript-eslint'

const WEB_FORBIDDEN = [
  { name: '@autodm/core', message: 'apps/web must not import server-only code.' },
  { name: '@autodm/api', message: 'apps/web must not import the API app.' },
  { name: 'mongodb', message: 'apps/web must not touch the database.' },
]

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/dist-ssr/**',
      '**/cdk.out/**',
      '**/coverage/**',
      '**/routeTree.gen.ts',
      '.superpowers/**',
      '.data/**',
      'playwright-report/**',
      'test-results/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.node },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    // Value imports from the MongoDB driver are only allowed inside the data layer.
    files: ['packages/**/*.ts', 'apps/api/**/*.ts', 'infra/**/*.ts'],
    ignores: ['packages/core/src/db/**', 'packages/core/src/testing/**', 'apps/api/scripts/**'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'mongodb',
              message: 'Import database access from @autodm/core/db instead.',
              allowTypeImports: true,
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    ...reactHooks.configs.flat.recommended,
    languageOptions: { globals: { ...globals.browser } },
    rules: {
      ...reactHooks.configs.flat.recommended.rules,
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: WEB_FORBIDDEN,
          patterns: [{ group: ['@autodm/core/*', '@autodm/api/*'], message: 'apps/web must not import server-only code.' }],
        },
      ],
    },
  },
  {
    // Apps get data through DataAccess (forOrg/system); raw collection access is core-only.
    // Tests and the test harness may inspect raw documents.
    files: ['apps/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}', 'apps/api/src/testing/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.property.name='collection']",
          message: 'Use DataAccess (forOrg/system) from @autodm/core/data instead of raw collections.',
        },
      ],
    },
  },
)
