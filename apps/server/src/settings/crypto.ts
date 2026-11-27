import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { AppError } from '@booktalk/core'

const ALGORITHM = 'aes-256-gcm'
const VERSION = 'v1'
const SECRET_FILE = 'secret.key'

export interface KeyCipher {
  seal(plain: string): string
  open(sealed: string): string
}

/**
 * 本机加密 API Key。
 * 诚实说明：这是"防止明文躺在数据库里"的本地加密，不是密钥托管——
 * 密钥文件和数据库在同一台机器上，能读文件的人也能解密。
 * 真正的方案是桌面壳接系统凭据（Keychain / Credential Manager），已列入 P1。
 */
export function createKeyCipher(secret: Buffer): KeyCipher {
  if (secret.length !== 32) throw new AppError('E_UNKNOWN', `加密密钥必须是 32 字节，实际 ${secret.length}`)

  return {
    seal(plain) {
      const iv = randomBytes(12)
      const cipher = createCipheriv(ALGORITHM, secret, iv)
      const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
      return [VERSION, iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join('.')
    },
    open(sealed) {
      const [version, iv, tag, data] = sealed.split('.')
      // data 允许是空串（明文为空），但不能 undefined
      if (version !== VERSION || !iv || !tag || data === undefined) {
        throw new AppError('E_UNKNOWN', '加密数据的格式不对')
      }
      const decipher = createDecipheriv(ALGORITHM, secret, Buffer.from(iv, 'base64'))
      decipher.setAuthTag(Buffer.from(tag, 'base64'))
      try {
        return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8')
      } catch (error) {
        throw new AppError('E_UNKNOWN', '解密失败：密钥文件被换过，或者数据被改过', { cause: error })
      }
    },
  }
}

/** 首次运行生成 data/secret.key；之后一直复用，丢了就需要重新录入 API Key */
export async function loadOrCreateSecret(dataDir: string): Promise<Buffer> {
  const path = join(dataDir, SECRET_FILE)
  try {
    return await readFile(path)
  } catch {
    const secret = randomBytes(32)
    await mkdir(dataDir, { recursive: true })
    await writeFile(path, secret, { mode: 0o600 })
    return secret
  }
}
