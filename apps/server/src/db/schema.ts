import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

/**
 * 表的权威 DDL 在 migrations/*.sql（包含索引），这里只做类型映射。
 * 两边必须同步改——列名是 snake_case，TS 侧是 camelCase。
 */

export const books = sqliteTable('books', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  author: text('author').notNull().default(''),
  lang: text('lang').notNull().default('zh-CN'),
  format: text('format').notNull(),
  coverPath: text('cover_path'),
  status: text('status').notNull().default('imported'),
  createdAt: text('created_at').notNull(),
})

export const chapters = sqliteTable('chapters', {
  id: text('id').primaryKey(),
  bookId: text('book_id').notNull(),
  idx: integer('idx').notNull(),
  title: text('title').notNull(),
  level: integer('level').notNull().default(2),
  charCount: integer('char_count').notNull().default(0),
  status: text('status').notNull().default('pending'),
})

export const jobs = sqliteTable('jobs', {
  id: text('id').primaryKey(),
  kind: text('kind').notNull(),
  bookId: text('book_id'),
  styleId: text('style_id'),
  mode: text('mode'),
  model: text('model'),
  status: text('status').notNull().default('pending'),
  progress: integer('progress').notNull().default(0),
  attempts: integer('attempts').notNull().default(0),
  maxAttempts: integer('max_attempts').notNull().default(3),
  payload: text('payload').notNull().default('{}'),
  error: text('error'),
  createdAt: text('created_at').notNull(),
  startedAt: text('started_at'),
  finishedAt: text('finished_at'),
})

export const chapterRuns = sqliteTable('chapter_runs', {
  id: text('id').primaryKey(),
  jobId: text('job_id').notNull(),
  chapterId: text('chapter_id').notNull(),
  attempt: integer('attempt').notNull().default(1),
  status: text('status').notNull(),
  inTok: integer('in_tok').notNull().default(0),
  outTok: integer('out_tok').notNull().default(0),
  ms: integer('ms').notNull().default(0),
  error: text('error'),
  createdAt: text('created_at').notNull(),
})

export const entities = sqliteTable('entities', {
  id: text('id').primaryKey(),
  bookId: text('book_id').notNull(),
  kind: text('kind').notNull(),
  canon: text('canon').notNull(),
  aliases: text('aliases').notNull().default('[]'),
  firstChapter: integer('first_chapter'),
})

export const glossary = sqliteTable('glossary', {
  bookId: text('book_id').notNull(),
  src: text('src').notNull(),
  dst: text('dst').notNull(),
  locked: integer('locked').notNull().default(0),
})

export const stylecards = sqliteTable('stylecards', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  spec: text('spec').notNull(),
  source: text('source').notNull().default('preset'),
  builtin: integer('builtin').notNull().default(0),
})

export const providers = sqliteTable('providers', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  baseUrl: text('base_url').notNull(),
  model: text('model').notNull(),
  keyCipher: text('key_cipher'),
  priceIn: integer('price_in'),
  priceOut: integer('price_out'),
})
