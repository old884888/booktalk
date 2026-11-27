import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { openDb } from '../db/client'
import { migrate, resolveMigrationsDir } from '../db/migrate'
import { StyleStore } from './style-store'

let store: StyleStore
let close: () => void

const CARD = {
  name: '冷幽默',
  tagline: '一本正经地说离谱事',
  description: '适合把悲剧讲成冷段子，句子短，结论反常识。',
  voice: '冷静的旁观者，不煽情，偶尔补一句不痛不痒的吐槽。',
  diction: '短句、口头语、数字具体；避免形容词堆砌。',
  techniques: ['先用平铺直叙铺三句，第四句丢反转', '关键处用一句短评收束'],
  avoid: ['抒情长句', '感叹号'],
  samples: ['他说不疼。后来他再也没提过那只手。'],
  recommendedMode: 'L2' as const,
}

beforeEach(() => {
  const db = openDb(':memory:')
  migrate(db.raw, resolveMigrationsDir())
  store = new StyleStore(db.raw)
  close = () => db.raw.close()
})

afterEach(() => {
  close()
})

describe('StyleStore', () => {
  it('内置卡可读不可改，列表里标成只读', () => {
    const list = store.list()
    expect(list.length).toBeGreaterThanOrEqual(4)
    const preset = list.find((card) => card.id === 'storyteller')
    expect(preset?.source).toBe('preset')
    expect(preset?.editable).toBe(false)
    expect(store.get('storyteller')?.voice).not.toBe('')
    expect(() => store.remove('storyteller')).toThrowError(/内置风格卡不能改/)
    expect(() => store.update('storyteller', CARD)).toThrowError(/内置风格卡不能改/)
  })

  it('新建自定义卡后可以读到、能用、可编辑', () => {
    const created = store.create(CARD)
    expect(created.editable).toBe(true)
    expect(created.id.startsWith('c-')).toBe(true)

    const list = store.list()
    expect(list.some((card) => card.id === created.id && card.name === '冷幽默')).toBe(true)

    const card = store.get(created.id)
    expect(card?.voice).toContain('旁观者')
    expect(card?.techniques).toHaveLength(2)
  })

  it('复制内置卡得到一份可改的副本，重名自动加后缀', () => {
    const copy = store.duplicate('storyteller')
    expect(copy.name).toBe('说书人 副本')
    expect(copy.editable).toBe(true)
    expect(copy.id).not.toBe('storyteller')

    const second = store.duplicate('storyteller')
    expect(second.name).toBe('说书人 副本 2')
  })

  it('改名、改内容都生效；和别的卡重名要报错', () => {
    const created = store.create(CARD)
    const updated = store.update(created.id, { ...CARD, name: '冷幽默 v2', tagline: '改了' })
    expect(updated.name).toBe('冷幽默 v2')
    expect(store.get(created.id)?.tagline).toBe('改了')

    expect(() => store.update(created.id, { ...CARD, name: '说书人' })).toThrowError(/已经有叫/)
  })

  it('导入分享文件：内容进库，重名不覆盖只加后缀', () => {
    const pkg = store.toPackage('storyteller')
    const first = store.importPackage(pkg)
    expect(first.source).toBe('imported')
    const second = store.importPackage(pkg)
    expect(second.name).not.toBe(first.name)
    expect(store.list().filter((card) => card.source === 'imported')).toHaveLength(2)
  })

  it('导入格式不对时给出明确错误', () => {
    expect(() => store.importPackage({ hello: 'world' })).toThrowError(/有效的风格卡/)
  })

  it('导出的包里只有配方，没有书稿', () => {
    const pkg = store.toPackage('storyteller')
    expect(pkg.format).toBe('booktalk.stylecard')
    expect(pkg.version).toBe(1)
    expect(Object.keys(pkg.card).sort()).toEqual(
      ['avoid', 'description', 'diction', 'name', 'recommendedMode', 'samples', 'tagline', 'techniques', 'voice'].sort(),
    )
  })

  it('删掉自定义卡后就查不到了', () => {
    const created = store.create(CARD)
    store.remove(created.id)
    expect(store.get(created.id)).toBeNull()
    expect(store.summary(created.id)).toBeNull()
  })
})
