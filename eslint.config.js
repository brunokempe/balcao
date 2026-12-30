import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

/** As dependências apontam sempre para dentro: apresentação e infraestrutura → aplicação → domínio. */
const forbid = (files, group, message) => ({
  files,
  rules: { 'no-restricted-imports': ['error', { patterns: [{ group, message }] }] },
});

export default tseslint.config(
  { ignores: ['**/dist', '**/data', '**/node_modules'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      // Tirar um campo com `{ campo: _campo, ...resto }` é a forma de esconder dados na resposta.
      '@typescript-eslint/no-unused-vars': [
        'error',
        { ignoreRestSiblings: true, argsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['apps/pdv/public/sw.js'],
    languageOptions: {
      globals: {
        self: 'readonly',
        caches: 'readonly',
        fetch: 'readonly',
        Response: 'readonly',
        URL: 'readonly',
      },
    },
  },
  { files: ['**/*.tsx', 'apps/pdv/**/*.ts'], ...reactHooks.configs.flat['recommended-latest'] },
  forbid(
    ['apps/api/src/domain/**'],
    [
      '**/application/**',
      '**/infrastructure/**',
      '**/presentation/**',
      '**/main/**',
      'node:*',
      'fastify*',
      'zod',
      '@balcao/*',
    ],
    'O domínio não depende de nenhuma outra camada.',
  ),
  forbid(
    ['apps/api/src/application/**'],
    [
      '**/infrastructure/**',
      '**/presentation/**',
      '**/main/**',
      'node:*',
      'fastify*',
      'zod',
      '@balcao/*',
    ],
    'A aplicação só conhece o domínio e as próprias portas.',
  ),
  forbid(
    ['apps/api/src/infrastructure/**'],
    ['**/presentation/**', '**/main/**', 'fastify*'],
    'A infraestrutura só implementa portas da aplicação.',
  ),
  forbid(
    ['apps/api/src/presentation/**'],
    ['**/infrastructure/**', '**/main/**'],
    'A apresentação usa os serviços que recebe do main.',
  ),
  forbid(
    ['packages/ui-kit/src/**'],
    ['@balcao/*', 'react-router', '@tanstack/*'],
    'O UI Kit não conhece regras nem rotas do caixa.',
  ),
);
