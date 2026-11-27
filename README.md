# BookTalk · 书说

[![ci](https://github.com/old884888/booktalk/actions/workflows/ci.yml/badge.svg)](https://github.com/old884888/booktalk/actions/workflows/ci.yml)

**Re-voice a book you own into another style, and export a readable EPUB.**
Local-first, single user, bring your own API key. No cloud, no account, no telemetry.

> ⚠️ **Personal use only.** BookTalk rewrites books you have the right to use, for your
> own reading. Publishing or distributing a derivative of a copyrighted work is
> infringement — rewriting every sentence does not change that. Read
> [DISCLAIMER.md](DISCLAIMER.md) before you start.

[中文说明](README.zh-CN.md) · [Roadmap](docs/路线图.md) · [Docs](docs/)

## What it does

- **Import your own book** — TXT (UTF-8 / UTF-16 / GB18030 auto-detect) or EPUB
  (EPUB2 NCX + EPUB3 nav, images preserved and never sent to the model).
- **Pick a style** — 9 built-in voice cards (storyteller, wry history, classical,
  academic, 小红书, 贴吧, B站, 抖音, 知乎) plus your own cards, shareable as
  `.stylecard.json`.
- **Try before you commit** — preview a chapter opening in 1–4 styles side by side,
  with token, latency and cost estimates.
- **Rewrite a chapter** — paragraph-aligned (L1 polish / L2 rewrite / L3 retell) with
  id-alignment checks for missing, extra or reordered paragraphs, or whole-chapter
  (R1 rewrite / R2 restructure) with automatic chunking for long chapters.
- **It pushes back on lazy output** — every result is compared with the source: if it
  copies whole sentences, or opens every paragraph with the same tic, it is rejected
  and retried once with stricter instructions.
- **Check facts without a model** — numbers, dates, percentages and quoted proper
  nouns are extracted from the source and diffed against the rewrite.
- **Rewrite the whole book** — 3 chapters in parallel by default, resumable, cancellable,
  with running cost.
- **Export** — EPUB 3 with images, inline emphasis and an "AI-generated" notice page.
- **Everything stays on disk** — books, results and keys under `data/`, keys encrypted
  with AES-256-GCM, no call to any server except the LLM endpoint you configure.

## Screenshots

![Chapter list and reader](docs/images/book-page.png)

![Style card distillation](docs/images/style-draft.png)

## Quick start

Requires **Node ≥ 22** and **pnpm ≥ 10**.

```bash
git clone https://github.com/old884888/booktalk.git
cd booktalk
pnpm i
pnpm samples        # two original sample books in samples/
pnpm dev            # server :8787 · web :5173
```

Open <http://127.0.0.1:5173>, then drag `samples/sample-chapters.txt` or
`samples/sample-book.epub` into the shelf. Add your model endpoint in
**模型设置** (any OpenAI-compatible API).

**No API key?** Run a fake endpoint and try the whole pipeline:

```bash
pnpm mock-llm       # :8899, returns placeholder text shaped like the style
```

Then set endpoint `http://127.0.0.1:8899/v1`, model `mock-writer`, key anything.
It is a stub — good for checking the plumbing, useless for judging quality.

On Windows you can also double-click **`启动书说.bat`** (builds if needed, starts the
server on :8787 and opens the browser) and **`关闭书说.bat`** to stop it.

## How it works

```
apps/web  React 19 + Vite ──▶ apps/server  Fastify + SQLite ──▶ packages/core  pure logic
                                        ├── packages/adapters  TXT / EPUB
                                        └── packages/providers  LLM client, retries, pricing
```

- Rewrites are exchanged as marked text (`@@p<id>@@`), so paragraph alignment is
  checked mechanically instead of trusted.
- One chapter per request: input is capped at 12k tokens and does **not** grow with the
  book. Context costs are linear in chapters, not quadratic.
- Long chapters are split at paragraph boundaries (~6k chars per chunk) and stitched
  back, with the previous chunk's tail fed in to keep the voice continuous.
- Results are fingerprinted to the chapter; structural edits quarantine stale output
  under `out.stale-*` instead of silently mixing chapters.

## Development

```bash
pnpm lint          # eslint + file naming + layering / import-cycle checks
pnpm typecheck
pnpm test          # vitest, fully mocked, no network
pnpm check:secrets # scans tracked files for keys, manuscripts, local paths
pnpm build         # apps/*/dist, then: node apps/server/dist/main.js
```

Read [AGENTS.md](AGENTS.md) and [CONTRIBUTING.md](CONTRIBUTING.md) before changing
code: the layering rules, the 400-line file cap and the "no IO in core" rule are
enforced by scripts, not by good intentions.

## License

[MIT](LICENSE). Book content is **not** covered: the sample books under `samples/` are
original text written for testing, and nothing you import ever leaves your machine
except through the API endpoint you choose.
