import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { createKeyCipher, loadOrCreateSecret } from './crypto'

const tempDirs: string[] = []

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

const secret = Buffer.alloc(32, 7)

describe('createKeyCipher', () => {
  it('加密后能解回原文', () => {
    const cipher = createKeyCipher(secret)
    const sealed = cipher.seal('sk-abcdefg-123456')
    expect(sealed).not.toContain('sk-abcdefg')
    expect(cipher.open(sealed)).toBe('sk-abcdefg-123456')
  })

  it('同一明文两次加密结果不同（IV 随机）', () => {
    const cipher = createKeyCipher(secret)
    expect(cipher.seal('same')).not.toBe(cipher.seal('same'))
  })

  it('密文被篡改会解密失败，而不是返回垃圾', () => {
    const cipher = createKeyCipher(secret)
    const sealed = cipher.seal('sk-abcdefg')
    const parts = sealed.split('.')
    const tampered = [parts[0], parts[1], parts[2], Buffer.from('改了').toString('base64')].join('.')
    expect(() => cipher.open(tampered)).toThrowError()
  })

  it('换一把密钥也解不开', () => {
    const sealed = createKeyCipher(secret).seal('sk-x')
    const other = createKeyCipher(Buffer.alloc(32, 9))
    expect(() => other.open(sealed)).toThrowError()
  })

  it('密钥长度不对直接报错', () => {
    expect(() => createKeyCipher(Buffer.alloc(16))).toThrowError(/32 字节/)
  })

  it('空字符串也能加密解密', () => {
    const cipher = createKeyCipher(secret)
    expect(cipher.open(cipher.seal(''))).toBe('')
  })
})

describe('loadOrCreateSecret', () => {
  it('首次生成，第二次读回同一个密钥', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'booktalk-secret-'))
    tempDirs.push(dir)

    const first = await loadOrCreateSecret(dir)
    const second = await loadOrCreateSecret(dir)
    expect(first.equals(second)).toBe(true)
    expect(first.length).toBe(32)
    expect((await readFile(join(dir, 'secret.key'))).equals(first)).toBe(true)
  })
})
