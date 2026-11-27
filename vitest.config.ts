import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const alias = (p: string) => fileURLToPath(new URL(p, import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      '@booktalk/core': alias('./packages/core/src/index.ts'),
      '@booktalk/adapters': alias('./packages/adapters/src/index.ts'),
      '@booktalk/providers': alias('./packages/providers/src/index.ts'),
    },
  },
  test: {
    include: ['packages/**/*.test.ts', 'apps/server/**/*.test.ts', 'apps/web/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['./vitest.setup.ts'],
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts'],
      exclude: ['**/*.test.ts', '**/index.ts'],
      thresholds: { lines: 70, functions: 70, branches: 65 },
    },
  },
})
