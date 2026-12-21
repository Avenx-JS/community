// @ts-check
import eslint from '@eslint/js';
import angular from 'angular-eslint';
import boundaries from 'eslint-plugin-boundaries';
import prettierRecommended from 'eslint-plugin-prettier/recommended';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

// Missing on the server, or shared by all visitors there (BroadcastChannel).
const BROWSER_GLOBALS = [
  'window',
  'document',
  'navigator',
  'location',
  'history',
  'screen',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  'matchMedia',
  'getComputedStyle',
  'requestAnimationFrame',
  'requestIdleCallback',
  'scrollTo',
  'alert',
  'confirm',
  'prompt',
  'CSS',
  'Image',
  'IntersectionObserver',
  'MutationObserver',
  'ResizeObserver',
  'BroadcastChannel',
  'XMLHttpRequest',
];
const BROWSER_GLOBALS_MESSAGE =
  'Public pages are rendered on the server too: inject(DOCUMENT), and use it in afterNextRender or an event handler (README.md, "Rendering").';

export default defineConfig(
  // core/api/generated: written by "npm run api:generate"; e2e/results and
  // e2e/report: written by "npm run e2e".
  globalIgnores([
    'dist/',
    '.angular/',
    'coverage/',
    'src/app/core/api/generated/',
    'e2e/results/',
    'e2e/report/',
  ]),
  {
    linterOptions: { reportUnusedDisableDirectives: 'error' },
  },
  {
    files: ['**/*.ts'],
    extends: [
      eslint.configs.recommended,
      tseslint.configs.recommendedTypeChecked,
      angular.configs.tsRecommended,
      prettierRecommended,
    ],
    // Lints inline templates with the HTML rules below.
    processor: angular.processInlineTemplates,
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@angular-eslint/component-selector': [
        'error',
        [
          { type: 'element', prefix: 'app', style: 'kebab-case' },
          // For components on native elements, such as button[appButton].
          { type: 'attribute', prefix: 'app', style: 'camelCase' },
        ],
      ],
      '@angular-eslint/directive-selector': [
        'error',
        { type: 'attribute', prefix: 'app', style: 'camelCase' },
      ],
    },
  },
  // The dependency rule of README.md ("Structure"). Keep both in step.
  {
    files: ['src/app/**/*.ts'],
    plugins: { boundaries },
    settings: {
      'import/resolver': { typescript: { project: 'tsconfig.app.json' } },
      'boundaries/dependency-nodes': ['import', 'export', 'dynamic-import'],
      'boundaries/elements': [
        { type: 'feature', pattern: 'src/app/features/*', capture: ['feature'] },
        { type: 'layout', pattern: 'src/app/layout' },
        { type: 'core', pattern: 'src/app/core' },
        { type: 'shared', pattern: 'src/app/shared' },
      ],
    },
    rules: {
      'boundaries/dependencies': [
        'error',
        {
          default: 'disallow',
          policies: [
            {
              from: { element: { types: ['feature', 'layout'] } },
              allow: { to: { element: { types: ['core', 'shared'] } } },
            },
            {
              from: { element: { type: 'core' } },
              allow: { to: { element: { type: 'shared' } } },
            },
          ],
        },
      ],
    },
  },
  {
    // These folders must not import the files directly in src/app either.
    files: ['src/app/{core,layout,shared,features}/**/*.ts'],
    rules: { 'boundaries/no-unknown-dependencies': 'error' },
  },
  {
    // The specs run in a browser environment.
    files: ['src/app/**/*.ts'],
    ignores: ['**/*.spec.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...BROWSER_GLOBALS.map((name) => ({ name, message: BROWSER_GLOBALS_MESSAGE })),
      ],
      'no-restricted-properties': [
        'error',
        ...BROWSER_GLOBALS.map((property) => ({
          object: 'globalThis',
          property,
          message: BROWSER_GLOBALS_MESSAGE,
        })),
      ],
    },
  },
  {
    files: ['src/app/{layout,shared,features}/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@angular/common/http',
              importNames: ['HttpClient', 'httpResource'],
              message: 'Call the API through the generated client in core/api (README.md).',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/app/*.ts'],
    rules: {
      // Matches static imports only: import() stays possible.
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['./features/**'],
              message: 'Features are lazy loaded: use import() in app.routes.ts.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.html'],
    extends: [angular.configs.templateRecommended, angular.configs.templateAccessibility],
  },
  {
    // Template files only: Prettier already formats inline templates as part of
    // their .ts file.
    files: ['src/**/*.html'],
    ignores: ['**/*.ts/**'],
    extends: [prettierRecommended],
  },
);
