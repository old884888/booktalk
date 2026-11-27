import { defineConfig } from 'tsup'

export default defineConfig({
  entry: ['src/main.ts'],
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  clean: true,
  sourcemap: true,
  // 工作区包是 TS 源码，必须打进产物；npm 依赖保持外部引用
  noExternal: [/^@booktalk\//],
  tsconfig: '../../tsconfig.json',
  publicDir: 'migrations',
})
