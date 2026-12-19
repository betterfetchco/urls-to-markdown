<!-- engineering-standard v1: AGENTS.md -->
# urls-to-markdown

## What this is

A public GitHub template from BetterFetch. It turns the URLs listed in
`urls.txt` into frontmatter-tagged Markdown under `docs/`, using the BetterFetch
scrape API (`POST https://betterfetch.co/api/v1/scrape`). People copy it with
"Use this template" and run it from GitHub Actions (weekly or on demand) or on
their own machine with `node sync.mjs`. Nothing is hosted: what is on main is
what each new copy gets.

- `sync.mjs`: the whole tool, Node built-ins only.
- `urls.txt`: the URLs to sync, one per line (`#` starts a comment).
- `docs/`: the synced Markdown and `docs/INDEX.md`, written by `sync.mjs`; not
  edited by hand.
- `test/`: the `node:test` suites (`*.test.mjs`) and
  `test/support/no-network.mjs`, which blocks `fetch` in every test process.
- `.github/workflows/`: `ci.yml` (the standard's CI) and `sync.yml` (the sync
  itself, which commits to main).

## Commands

- Verify: `npm run verify`. CI runs exactly this as its Verify step, and every
  change must pass it before a PR. It is hermetic: no network, secrets or real
  database (tests use a fake key, a temporary `HOME` and a stubbed `fetch`, and
  `test/support/no-network.mjs` makes any other request fail).
- Install: `npm ci`, from the lockfile only. There are no packages to install;
  it checks that `package-lock.json` matches package.json.
- Run locally: `node sync.mjs` (or `npm run sync`). It needs a real
  `BETTERFETCH_API_KEY`, spends BetterFetch credits and rewrites `docs/`.

## Project rules

Each rule names the gate that fails when the rule is broken.

- Toolchain pins agree everywhere: `.nvmrc` (24.24.0), package.json `engines`
  (`>=24.24.0 <25`) and `packageManager` (`npm@11.21.3`), and CI reads Node
  from `.nvmrc`. Gate: `scripts/standard-check.sh` from the engineering
  standard. `sync.yml` reads `.nvmrc` too, but no gate checks that file.
- No inline lint or type suppressions in `sync.mjs` or `test/`. There is no
  linter yet, only this guard (the template is one file with no
  dependencies); a linter added later keeps its rule changes in its config,
  each with a reason. Gate: `test/guards.test.mjs`.
- `sync.mjs` imports only `node:` built-ins and package.json has no
  `dependencies`, so people who copy the template never run `npm install`.
  Gate: `test/guards.test.mjs`.
- Tests never reach the network or spend credits: a test stubs `fetch` with
  `t.mock.method(globalThis, "fetch", ...)`, and any call it does not stub
  fails. Gate: `npm run verify`, which preloads `test/support/no-network.mjs`.

## Deploying

This repo is not deployed. People get it by copying the template on GitHub,
so a merge to main is what the next copy gets; nothing is published to npm
(package.json is `private`).

## Database

This repo has no database.

## Working here

- Branch from `origin/main`. Land changes through a PR whose "All required
  checks" passed, squash-merged.
- No inline lint or type suppressions (`eslint-disable`, `@ts-ignore`,
  `# noqa`, `# type: ignore`, `swiftlint:disable`, `#pragma warning disable`);
  fix the code, or change the config with a reason.
- Secrets never enter git: `.env*` files are ignored except `.env.example`,
  and gitleaks scans every commit on every branch in CI. Never print or paste a
  secret value.
- Running `node sync.mjs` with a real key calls the BetterFetch API, spends
  credits and rewrites `docs/`: do it only when asked. Tests and CI need no
  key.
- `sync.yml` commits `docs/` to main as `github-actions[bot]` when the
  `BETTERFETCH_API_KEY` Actions secret is set. This repo does not set it, so
  the weekly run skips with a notice, and a manual run fails and says how to
  add it. If the secret is ever set here, the standard's ruleset (pull
  requests required on main) rejects that push.
- Install instructions use `npx -y github:betterfetchco/betterfetch-mcp login`
  until `@betterfetch/mcp` is published on npm.

## Standard

This repo follows [engineering standard v1](https://github.com/PaulCrossland1/engineering-standard)
at tier **T0**. Waivers: S1 (private remote): the repo is public on purpose,
because it is a GitHub template people copy.
