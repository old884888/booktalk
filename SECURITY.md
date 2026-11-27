# Security

## What this project stores

- **Your books** live under `data/books/` on your machine only. Nothing under `data/`
  is part of this repository, and the server never uploads a manuscript anywhere
  except the LLM endpoint *you* configure.
- **API keys** are encrypted with AES-256-GCM. The encryption key lives in
  `data/secret.key` (created on first run, git-ignored). Keys are decrypted in memory
  only when a model call is made.
- **Logs** (`data/logs/`) contain book ids and chapter indices, not manuscript text
  and never the key itself.

## Reporting a problem

If you find a way to leak a key, a manuscript, or a local file path through the app
or the repository, please open a **private** security advisory on GitHub
("Security" tab → "Report a vulnerability") instead of a public issue.

## If you think you committed a secret

1. Revoke/rotate the key with your provider immediately — assume it is public.
2. Remove it from history (`git filter-repo --path <file> --invert-paths`, then
   force-push) — deleting the file in a new commit is **not** enough.
3. Open a private advisory so the maintainers can help.

## Automated guard

`pnpm check:secrets` scans every tracked file for key-shaped strings, private-key
headers, local user paths, and forbidden paths (`data/`, `*.key`, `*.db`). It runs in
CI on every push. GitHub **secret scanning** and **push protection** are enabled on
this repository as a second line of defence.
