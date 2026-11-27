# Contributing

Thanks for taking a look. This is a small, opinionated local-first tool; the rules
below keep it usable.

## Before you open a PR

```bash
pnpm i
pnpm lint        # eslint + file naming + layering/import-cycle checks
pnpm typecheck
pnpm test        # vitest, fully mocked, no network
```

All four must pass. CI runs the same set plus `pnpm build` and `pnpm check:secrets`.

## Hard rules (also in `AGENTS.md`)

- One file, one concept, **≤ 400 lines** (blank lines and comments excluded). No
  `utils.ts` / `helpers.ts`.
- `packages/core` has **no IO**: no `fs`, `node:*`, `http`, `process`, `Date.now()`,
  `Math.random()`, `console`. Time and randomness are injected.
- All model calls go through `packages/providers`. No `fetch("https://api...")` in
  business code.
- Never commit anything under `data/`, any `*.db`, `*.key`, or a manuscript.
  Scripts and tests must use a temp directory.
- Don't add dependencies or top-level directories without a note under
  `docs/decisions/`.
- Prompt changes go to `packages/core/src/pipeline/prompts/CHANGELOG.md` and must keep
  the prompt tests green.

## Scope

- **Welcome**: import robustness, rewrite quality and checks, UI polish, docs,
  Windows/macOS/Linux quirks, tests.
- **Out of scope** (see `docs/路线图.md`): DRM circumvention, hosted/SaaS, multi-user,
  changing the plot, cloud billing.

## License

By contributing you agree that your contribution is licensed under the MIT license of
this repository.
