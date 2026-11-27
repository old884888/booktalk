import { describe, expect, it } from 'vitest'

import { openDb } from '../db/client'
import { migrate, resolveMigrationsDir } from '../db/migrate'
import { createKeyCipher } from './crypto'
import { ProviderStore } from './provider-store'

function setup(): { store: ProviderStore; close: () => void } {
  const db = openDb(':memory:')
  migrate(db.raw, resolveMigrationsDir())
  const store = new ProviderStore(db.raw, createKeyCipher(Buffer.alloc(32, 3)))
  return { store, close: () => db.raw.close() }
}

const base = { name: '国产端点', baseUrl: 'https://api.example.com/v1', model: 'chat-model' }

describe('ProviderStore', () => {
  it('创建后列表里看不到明文 Key，只留尾部提示', () => {
    const { store, close } = setup()
    const created = store.create({ ...base, apiKey: 'sk-secret-abcdef' })

    expect(created.hasKey).toBe(true)
    expect(created.keyHint).toBe('••••cdef')
    expect(JSON.stringify(store.list())).not.toContain('sk-secret-abcdef')
    close()
  })

  it('服务端能取回明文 Key 用于调用', () => {
    const { store, close } = setup()
    const created = store.create({ ...base, apiKey: 'sk-secret-abcdef' })
    expect(store.getFull(created.id)?.apiKey).toBe('sk-secret-abcdef')
    close()
  })

  it('更新时不传 apiKey 会保留旧 Key', () => {
    const { store, close } = setup()
    const created = store.create({ ...base, apiKey: 'sk-old-1234' })
    store.update(created.id, { ...base, model: 'newer-model' })
    expect(store.getFull(created.id)?.apiKey).toBe('sk-old-1234')
    expect(store.getFull(created.id)?.model).toBe('newer-model')
    close()
  })

  it('更新时传新 apiKey 会替换', () => {
    const { store, close } = setup()
    const created = store.create({ ...base, apiKey: 'sk-old-1234' })
    store.update(created.id, { ...base, apiKey: 'sk-new-8888' })
    expect(store.getFull(created.id)?.apiKey).toBe('sk-new-8888')
    close()
  })

  it('价格按分存储、按元读回', () => {
    const { store, close } = setup()
    const created = store.create({ ...base, priceIn: 1.25, priceOut: 8.5 })
    expect(created.priceIn).toBe(1.25)
    expect(created.priceOut).toBe(8.5)
    expect(store.getFull(created.id)?.priceOut).toBe(8.5)
    close()
  })

  it('拒绝非法地址与空名称', () => {
    const { store, close } = setup()
    expect(() => store.create({ ...base, baseUrl: 'ftp://x' })).toThrowError(/http/)
    expect(() => store.create({ ...base, name: '  ' })).toThrowError(/名称/)
    expect(() => store.create({ ...base, model: '' })).toThrowError(/模型名/)
    close()
  })

  it('first() 在没有配置时返回 null，删除后也返回 null', () => {
    const { store, close } = setup()
    expect(store.first()).toBeNull()
    const created = store.create({ ...base, apiKey: 'sk-a' })
    expect(store.first()?.id).toBe(created.id)
    expect(store.remove(created.id)).toBe(true)
    expect(store.first()).toBeNull()
    expect(store.remove(created.id)).toBe(false)
    close()
  })
})
