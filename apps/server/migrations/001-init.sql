-- 001 初始结构。以后每次改表结构都新增一个文件，不要改这个。
-- 这张脚本只做 CREATE IF NOT EXISTS，可以在新库上反复执行。

CREATE TABLE IF NOT EXISTS books (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  author      TEXT NOT NULL DEFAULT '',
  lang        TEXT NOT NULL DEFAULT 'zh-CN',
  format      TEXT NOT NULL,
  cover_path  TEXT,
  status      TEXT NOT NULL DEFAULT 'imported',
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chapters (
  id         TEXT PRIMARY KEY,
  book_id    TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  idx        INTEGER NOT NULL,
  title      TEXT NOT NULL,
  level      INTEGER NOT NULL DEFAULT 2,
  char_count INTEGER NOT NULL DEFAULT 0,
  status     TEXT NOT NULL DEFAULT 'pending'
);
CREATE INDEX IF NOT EXISTS idx_chapters_book ON chapters(book_id, idx);

CREATE TABLE IF NOT EXISTS jobs (
  id           TEXT PRIMARY KEY,
  kind         TEXT NOT NULL,
  book_id      TEXT,
  style_id     TEXT,
  mode         TEXT,
  model        TEXT,
  status       TEXT NOT NULL DEFAULT 'pending',
  progress     INTEGER NOT NULL DEFAULT 0,
  attempts     INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  payload      TEXT NOT NULL DEFAULT '{}',
  error        TEXT,
  created_at   TEXT NOT NULL,
  started_at   TEXT,
  finished_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status, created_at);
CREATE INDEX IF NOT EXISTS idx_jobs_book ON jobs(book_id);

CREATE TABLE IF NOT EXISTS chapter_runs (
  id         TEXT PRIMARY KEY,
  job_id     TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  chapter_id TEXT NOT NULL,
  attempt    INTEGER NOT NULL DEFAULT 1,
  status     TEXT NOT NULL,
  in_tok     INTEGER NOT NULL DEFAULT 0,
  out_tok    INTEGER NOT NULL DEFAULT 0,
  ms         INTEGER NOT NULL DEFAULT 0,
  error      TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chapter_runs_job ON chapter_runs(job_id);

CREATE TABLE IF NOT EXISTS entities (
  id            TEXT PRIMARY KEY,
  book_id       TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL,
  canon         TEXT NOT NULL,
  aliases       TEXT NOT NULL DEFAULT '[]',
  first_chapter INTEGER
);
CREATE INDEX IF NOT EXISTS idx_entities_book ON entities(book_id, kind);

CREATE TABLE IF NOT EXISTS glossary (
  book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  src     TEXT NOT NULL,
  dst     TEXT NOT NULL,
  locked  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (book_id, src)
);

CREATE TABLE IF NOT EXISTS stylecards (
  id      TEXT PRIMARY KEY,
  name    TEXT NOT NULL,
  spec    TEXT NOT NULL,
  source  TEXT NOT NULL DEFAULT 'preset',
  builtin INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS providers (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  base_url   TEXT NOT NULL,
  model      TEXT NOT NULL,
  key_cipher TEXT,
  price_in   INTEGER,
  price_out  INTEGER
);
