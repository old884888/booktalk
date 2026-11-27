import { rename, unlink, writeFile } from 'node:fs/promises'

let counter = 0

/**
 * 先写临时文件再 rename：崩溃时要么是旧文件，要么是新文件，不会留下半截 JSON。
 * rename 在同一分区上是原子的；data/ 里的文件都在同一棵树下。
 */
export async function writeFileAtomic(path: string, data: string | Uint8Array): Promise<void> {
  const temp = `${path}.tmp-${process.pid}-${counter}`
  counter += 1
  try {
    await writeFile(temp, data)
    await rename(temp, path)
  } catch (error) {
    await unlink(temp).catch(() => undefined)
    throw error
  }
}
