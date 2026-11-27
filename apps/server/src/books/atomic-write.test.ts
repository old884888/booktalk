import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { writeFileAtomic } from './atomic-write'

const tempDirs: string[] = []

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'booktalk-atomic-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('writeFileAtomic', () => {
  it('写完能读回来，且不留下临时文件', async () => {
    const dir = await tempDir()
    const path = join(dir, 'a.json')
    await writeFileAtomic(path, '{"a":1}')
    expect(await readFile(path, 'utf8')).toBe('{"a":1}')
    expect(await readdir(dir)).toEqual(['a.json'])
  })

  it('覆盖已有文件也是原子的，不会出现半截内容', async () => {
    const dir = await tempDir()
    const path = join(dir, 'a.json')
    await writeFileAtomic(path, '{"a":1}')
    await writeFileAtomic(path, '{"a":2,"longer":"yes"}')
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ a: 2, longer: 'yes' })
    expect(await readdir(dir)).toEqual(['a.json'])
  })
})
