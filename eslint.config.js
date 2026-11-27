import js from '@eslint/js'
import tseslint from 'typescript-eslint'

/** 这些限制对应 docs/工程约定.md §1/§2/§11，改规则前先改文档 */
export default tseslint.config(
  {
    ignores: ['**/dist/**', '**/node_modules/**', 'data/**', 'coverage/**', '**/*.d.ts'],
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      // §1.1 行数三档：400 是常规上限，1000 红线由 scripts/check-names.mjs 兜底
      'max-lines': ['error', { max: 400, skipBlankLines: true, skipComments: true }],
      'max-lines-per-function': ['warn', { max: 90, skipBlankLines: true, skipComments: true }],
      complexity: ['warn', 18],

      'no-console': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      eqeqeq: ['error', 'always'],
      'prefer-const': 'error',
      'no-var': 'error',
    },
  },

  {
    // §2 core 必须是纯函数：无 IO、无环境、无全局副作用
    files: ['packages/core/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['node:*', 'fs', 'fs/*', 'path', 'http', 'https', 'net', 'os', 'child_process', 'crypto'], message: 'core 禁止 IO：请从参数注入' },
            { group: ['@booktalk/adapters', '@booktalk/providers', '@booktalk/*'], message: 'core 是最底层，不能依赖上层' },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'process', message: 'core 不允许读环境' },
        { name: 'console', message: 'core 不输出日志，日志由调用方注入' },
        { name: 'fetch', message: 'core 不联网' },
        { name: 'setTimeout', message: 'core 不受时间控制，需要等待请注入' },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Date', property: 'now', message: '时间必须从参数注入，否则无法快照测试' },
        { object: 'Math', property: 'random', message: '随机必须从参数注入' },
      ],
    },
  },

  {
    files: ['**/*.test.ts', 'vitest.setup.ts'],
    rules: {
      'max-lines': 'off',
      'max-lines-per-function': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },

  {
    files: ['**/*.config.{ts,js}', 'scripts/**/*.{mjs,ts}'],
    languageOptions: {
      globals: {
        process: 'readonly',
        console: 'readonly',
        URL: 'readonly',
        fetch: 'readonly',
        FormData: 'readonly',
        Blob: 'readonly',
        setTimeout: 'readonly',
        setInterval: 'readonly',
        clearInterval: 'readonly',
        TextDecoder: 'readonly',
        TextEncoder: 'readonly',
      },
    },
    rules: {
      'no-console': 'off',
      'max-lines': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
)
