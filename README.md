# URLs to Markdown

Turn any list of URLs into clean, frontmatter-tagged Markdown files committed right to your repo — ready for **RAG pipelines, Cursor/Claude context, Obsidian vaults, or knowledge bases** — with **zero servers** and **zero npm dependencies**, powered by [BetterFetch](https://betterfetch.co).

- **Just paste URLs into [`urls.txt`](urls.txt):** One URL per line. BetterFetch handles JavaScript rendering and anti-bot checks, stripping menus, scripts, and footers.
- **Clean output under [`docs/`](docs/):** Saves each page with YAML frontmatter (`title`, `source_url`, `fetched_at`) and auto-generates [`docs/INDEX.md`](docs/INDEX.md).
- **0 credits on failures:** Blocked or timed-out pages never deduct from your balance.

---

## 60-Second Setup (GitHub Actions — No Terminal Required)

1. **Create your copy:** Click **Use this template** (or **Fork**) at the top of this repo.
2. **Add your API key:** Get a free key at [betterfetch.co](https://betterfetch.co) (**1,500 free credits/month**), then add it under **Settings → Secrets and variables → Actions → New repository secret**:
   - `BETTERFETCH_API_KEY` = `bf_live_...`
3. **Edit [`urls.txt`](urls.txt) and run:** Paste the URLs you want to sync, then open **Actions → Sync URLs to Markdown → Run workflow**.

GitHub Actions syncs your URLs on demand or on a weekly schedule and commits updated Markdown files to `docs/`. Until the secret is set, the weekly run skips with a notice instead of failing.

---

## Local Quickstart

Requires **Node 24** (the version in [`.nvmrc`](.nvmrc); no `npm install` needed).

```bash
# Option A: 1-click browser login (reuses ~/.betterfetch/credentials.json)
npx -y github:betterfetchco/betterfetch-mcp login
node sync.mjs

# Option B: environment variable or .env file
cp .env.example .env
# add BETTERFETCH_API_KEY=bf_live_... to .env
node sync.mjs
```

Need JavaScript rendering for single-page apps? Set `BETTERFETCH_RENDER=true`:

```bash
BETTERFETCH_RENDER=true node sync.mjs
```

---

## Configuring `urls.txt`

Add one public URL per line. Lines starting with `#` and blank lines are ignored:

```text
# Docs & articles to keep synced as clean Markdown
https://betterfetch.co
https://modelcontextprotocol.io/introduction
```

Each URL is written to `docs/<hostname>/<path>.md` with YAML frontmatter:

```markdown
---
title: "BetterFetch"
source_url: "https://betterfetch.co"
fetched_at: "2026-12-09T00:00:00.000Z"
status_code: 200
---

# BetterFetch
...
```

---

## Credit Math

On BetterFetch's **Free plan (1,500 credits/month, concurrency 3)**:

- **300 pages** synced **every week** = 1,200 to 1,500 credits/month → **$0/mo**
- Failed or blocked requests cost **0 credits**

Need more volume? See plans at [betterfetch.co/dashboard?tab=billing](https://betterfetch.co/dashboard?tab=billing).

## License

MIT
