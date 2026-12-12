import js from '@eslint/js';
import globals from 'globals';

export default [
  {ignores: ['node_modules/**', 'dist/venues.json', 'dist/acceptance-stats.json']},
  js.configs.recommended,
  {
    // Browser modules: plain ES modules loaded straight from dist/, no bundler.
    files: ['dist/**/*.mjs'],
    languageOptions: {ecmaVersion: 2023, sourceType: 'module', globals: globals.browser},
  },
  {
    // Cloudflare Worker: one ES module with a default export (written as .js, checked as a module).
    files: ['cloudflare/**/*.js'],
    languageOptions: {ecmaVersion: 2023, sourceType: 'module', globals: {...globals.serviceworker, ...globals.worker}},
  },
  {
    // Node scripts run by CI and by hand.
    files: ['scripts/**/*.mjs', 'eslint.config.mjs'],
    languageOptions: {ecmaVersion: 2023, sourceType: 'module', globals: globals.node},
  },
  {
    // Playwright scripts: Node, plus browser globals for the callbacks that run inside the page.
    files: ['tests/**/*.mjs'],
    languageOptions: {ecmaVersion: 2023, sourceType: 'module', globals: {...globals.node, ...globals.browser}},
  },
  {
    rules: {
      'no-unused-vars': ['error', {args: 'none', caughtErrors: 'none', ignoreRestSiblings: true}],
      'no-empty': ['error', {allowEmptyCatch: true}],
      eqeqeq: ['error', 'always', {null: 'ignore'}],
      'no-var': 'error',
      'prefer-const': 'error',
      'no-shadow-restricted-names': 'error',
      'no-implicit-globals': 'error',
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-script-url': 'error',
    },
  },
];
