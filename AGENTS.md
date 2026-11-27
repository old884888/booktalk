# AGENTS.md · 书说 BookTalk

> 任何 AI 编码代理（或三个月后的我）进这个仓库，先读完本文件，再读 `docs/工程约定.md` 与 `docs/交接-新对话.md`。
> 本文件是**硬约束**。想违反可以，先改这个文件，并在 `docs/路线图.md` 记一笔。

**项目一句话**：把一本书用另一种说法重写，输出可读的 EPUB。本地优先、单用户、自带 API Key。

---

## 不可违反的 10 条

1. **单文件 ≤ 400 行**（空行、注释不计）。600 行以上必须在文件头三行写清"为什么不拆"。**1000 行是绝对红线，出现即打回。**
2. **禁止 `utils.ts` / `helpers.ts` / `common.ts` / `misc.ts`**。文件按概念命名，一个文件只做一件事（`chapterize.ts`、`normalize-punct.ts`、`parse-markers.ts`）。
3. **`packages/core` 内禁止 IO**：不许 import `fs` / `node:*` / `http` / `net`，不许用 `process`、`Date.now()`、`Math.random()`、`console`。时间、随机、读写全部从参数注入。
4. **所有模型调用只能走 `packages/providers`**。业务代码里出现 `fetch("https://api...` 一律打回。
5. **跨请求的状态必须落盘**（SQLite 或 `data/`），不许只活在内存或 React state 里。断点续跑是产品需求，不是优化项。
6. **单章输入 token ≤ 12k，且不随章号增长。** 改完装配器必须看这个数。
7. **正文输出不用 JSON**，用 `@@p<id>@@` 标记协议；JSON 只装元信息。
8. **Key、书稿全文不进日志、不进前端 bundle、不进导出文件、不上传第三方**（用户自己配置的 LLM 端点除外）。
9. **不实现 DRM 绕过**。不引入 `LangChain`、`moment`、`lodash` 全家桶。
10. **提交前必跑** `pnpm lint && pnpm typecheck && pnpm test`。不许说"应该能过"。

---

## 改动纪律

- 一次只改一个 pass 或一个 feature。**禁止顺手重构无关文件**。
- 动 prompt 必须同步 `packages/core/src/pipeline/prompts/CHANGELOG.md`，并跑相关 prompt 单测（`pnpm test packages/core/src/pipeline/prompts`）。
- 不新增依赖、不新增顶层目录，除非先写进 `docs/decisions/NNNN-*.md` 并确认。
- 代码里不留 `TODO`；要做的事写进 `docs/路线图.md` 的 Backlog。
- 大改前先给出「计划 + 影响面 + 回滚方式」，等确认再动手。
- 省 token 的工作方式见 `docs/省Token开发.md`；但测试、错误路径、安全不能省。

---

## 目录地图

```
apps/server/        Fastify：路由、SSE、job runner、静态托管
apps/web/           React + Vite：书架 / 试穿 / 进度 / 对照 / 设置
packages/core/      ★ 纯逻辑，无 IO：IR、改写/试看/整章/二次复核提示词、预算、切块、校验
packages/adapters/  TXT / EPUB 读写（唯一允许碰 fs 的地方之一）
packages/providers/ LLM 薄封装、SSE、重试、价目表、token 估算
data/books/<id>/    meta.json · source/ · ir/ · out/<风格>/<档位>/ · exports/ · assets/
```

依赖方向是单向的：
`web → server → core`，`server → adapters → core`，`server → providers → core`。
**core 不认识任何人。出现循环依赖立即打回。**

---

## 怎么跑

```bash
pnpm i
pnpm dev          # server :8787 + web :5173
pnpm test         # vitest（全 mock，不联网）
pnpm lint && pnpm typecheck
pnpm build        # 产物在 apps/server/dist/main.js 与 apps/web/dist，pnpm start 起本地服务
```

---

## 交付前自查（Definition of Done）

- [ ] 有类型、有测试、lint 通过
- [ ] 错误路径有处理：超时、429、解析失败、空章节、单章失败
- [ ] **中断了怎么办** / **失败一次怎么办** / **用户改主意怎么办** 三个问题都有答案
- [ ] 涉及 LLM 的改动跑过 prompt 单测，关键文本 diff 已人工确认
- [ ] 文档同步（README / prompts CHANGELOG / 本文件若规则变了）
