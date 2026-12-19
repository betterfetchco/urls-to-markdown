#!/usr/bin/env node
/**
 * URLs to Markdown sync powered by BetterFetch (zero dependencies, Node 24).
 *
 * Reads urls.txt, fetches clean Markdown via POST /api/v1/scrape, writes
 * frontmatter-tagged files under docs/<host>/<slug>.md, regenerates docs/INDEX.md,
 * and outputs a GitHub Actions Job Summary.
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const URLS_PATH = resolve(ROOT, "urls.txt");
const DOCS_DIR = resolve(ROOT, "docs");
const INDEX_PATH = join(DOCS_DIR, "INDEX.md");

export function loadDotEnv(filePath = join(ROOT, ".env")) {
  if (!existsSync(filePath)) return;
  for (const rawLine of readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

export function resolveApiKey() {
  const fromEnv = process.env.BETTERFETCH_API_KEY?.trim();
  if (fromEnv) return fromEnv;

  const credFile = join(homedir(), ".betterfetch", "credentials.json");
  if (!existsSync(credFile)) return null;
  try {
    const parsed = JSON.parse(readFileSync(credFile, "utf8"));
    return typeof parsed?.apiKey === "string" && parsed.apiKey.trim()
      ? parsed.apiKey.trim()
      : null;
  } catch {
    return null;
  }
}

export function parseUrlsFile(text) {
  const seen = new Set();
  const urls = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (!seen.has(line)) {
      seen.add(line);
      urls.push(line);
    }
  }
  return urls;
}

export function urlToRelativePath(rawUrl) {
  const u = new URL(rawUrl);
  const host = u.hostname.toLowerCase().replace(/^www\./, "").replace(/[^a-z0-9.-]+/g, "-");
  const rawPath = u.pathname.replace(/\/+$/, "").replace(/^\/+/, "");
  const cleanPath = rawPath
    ? rawPath
        .replace(/\.(html?|php|aspx?)$/i, "")
        .split("/")
        .map((seg) => seg.toLowerCase().replace(/[^a-z0-9-_]+/g, "-").replace(/^-+|-+$/g, ""))
        .filter(Boolean)
        .join("-")
    : "index";

  const querySuffix = u.search
    ? "-" +
      u.search
        .slice(1)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 40)
    : "";

  const filename = `${(cleanPath || "index").slice(0, 100)}${querySuffix}.md`;
  return join(host, filename);
}

function yamlString(value) {
  return JSON.stringify(String(value ?? ""));
}

export function buildMarkdownDocument({ url, title, description, statusCode, fetchedAt, markdown }) {
  const lines = ["---"];
  if (title) lines.push(`title: ${yamlString(title)}`);
  if (description) lines.push(`description: ${yamlString(description)}`);
  lines.push(`source_url: ${yamlString(url)}`);
  lines.push(`fetched_at: ${yamlString(fetchedAt)}`);
  if (typeof statusCode === "number") lines.push(`status_code: ${statusCode}`);
  lines.push("---", "", String(markdown || "").trim(), "");
  return lines.join("\n");
}

export async function scrapeUrl(url, { apiKey, apiBaseUrl, render = false, geo = null, timeoutMs = 45_000 }) {
  const payload = {
    url,
    formats: ["markdown"],
    onlyMainContent: true,
    render,
    mode: "generic",
    timeout: timeoutMs,
    ...(geo ? { geo } : {}),
  };

  for (let attempt = 0; attempt < 2; attempt++) {
    const resp = await fetch(`${apiBaseUrl}/api/v1/scrape`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        "X-Betterfetch-Client": "starter/urls-to-markdown",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs + 15_000),
    });

    if (resp.status === 429 && attempt === 0) {
      const retryAfter = Math.min(30, Math.max(2, Number(resp.headers.get("retry-after")) || 5));
      await new Promise((r) => setTimeout(r, retryAfter * 1000));
      continue;
    }

    const body = await resp.json().catch(() => ({ success: false, error: `HTTP ${resp.status}` }));
    const creditsUsed = Number(resp.headers.get("x-betterfetch-credits-used") ?? body.creditsUsed ?? 0);
    const creditsRemainingHeader = resp.headers.get("x-betterfetch-credits-remaining");
    const creditsRemaining =
      creditsRemainingHeader !== null
        ? Number(creditsRemainingHeader)
        : typeof body.creditsRemaining === "number"
          ? body.creditsRemaining
          : null;

    if (resp.status === 402) {
      const detail = body.detail ?? body;
      return {
        ok: false,
        creditsExhausted: true,
        errorCode: "credits_exhausted",
        error: detail.error || "Credit balance exhausted",
        upgradeUrl: detail.upgradeUrl || "https://betterfetch.co/dashboard?tab=billing",
        creditsUsed: 0,
        creditsRemaining: 0,
      };
    }

    if (!resp.ok || !body.success) {
      return {
        ok: false,
        errorCode: body.errorCode || `http_${resp.status}`,
        error: body.error || body.detail || `Request failed (HTTP ${resp.status})`,
        creditsUsed,
        creditsRemaining,
      };
    }

    const meta = body.data?.metadata ?? {};
    return {
      ok: true,
      title: meta.title ?? null,
      description: meta.description ?? null,
      statusCode: meta.statusCode ?? null,
      markdown: body.data?.markdown ?? "",
      creditsUsed,
      creditsRemaining,
    };
  }

  return { ok: false, errorCode: "rate_limited", error: "Rate limited after retry", creditsUsed: 0, creditsRemaining: null };
}

async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  let stopEarly = false;

  async function next() {
    while (!stopEarly) {
      const idx = cursor++;
      if (idx >= items.length) return;
      const res = await worker(items[idx], idx);
      results[idx] = res;
      if (res?.creditsExhausted) {
        stopEarly = true;
        return;
      }
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => next());
  await Promise.all(workers);
  return results;
}

function writeIndex(records, fetchedAt) {
  const okRecords = records.filter((r) => r.ok);
  const lines = [
    "# Synced Markdown Index",
    "",
    `Last updated: \`${fetchedAt}\``,
    "",
    "| Title | File | Source |",
    "|---|---|---|",
    ...okRecords.map((r) => {
      const label = (r.title || r.relPath).replace(/\|/g, "\\|");
      const posixRel = r.relPath.replace(/\\/g, "/");
      return `| ${label} | [\`${posixRel}\`](${posixRel}) | [link](${r.url}) |`;
    }),
    "",
  ];
  writeFileSync(INDEX_PATH, lines.join("\n"), "utf8");
}

function writeJobSummary(records, { creditsUsed, creditsRemaining }) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;

  const rows = records.map((r) => {
    const status = r.ok ? `Synced → \`docs/${r.relPath.replace(/\\/g, "/")}\`` : `Error: ${r.errorCode}`;
    return `| ${r.url} | ${status} |`;
  });

  const md = [
    "## URLs to Markdown Sync",
    "",
    "| URL | Result |",
    "|---|---|",
    ...rows,
    "",
    `**Credits used:** ${creditsUsed}` +
      (creditsRemaining !== null ? ` · **Remaining:** ${creditsRemaining}` : ""),
    "",
  ].join("\n");

  appendFileSync(summaryPath, md, "utf8");
}

export async function main() {
  loadDotEnv();

  const apiKey = resolveApiKey();
  if (!apiKey) {
    console.error(
      "Missing BETTERFETCH_API_KEY. Set it in .env, GitHub Secrets, or run `npx -y github:betterfetchco/betterfetch-mcp login`."
    );
    process.exitCode = 1;
    return;
  }

  const apiBaseUrl = (process.env.BETTERFETCH_API_URL || "https://betterfetch.co").replace(/\/$/, "");
  const concurrency = Math.max(1, Math.min(10, Number(process.env.BETTERFETCH_CONCURRENCY) || 3));
  const render = process.env.BETTERFETCH_RENDER === "true";
  const geo = process.env.BETTERFETCH_GEO?.trim() || null;

  const urls = parseUrlsFile(readFileSync(URLS_PATH, "utf8"));
  if (urls.length === 0) {
    console.log("No URLs found in urls.txt.");
    return;
  }

  mkdirSync(DOCS_DIR, { recursive: true });
  const fetchedAt = new Date().toISOString();
  let totalCreditsUsed = 0;
  let lastCreditsRemaining = null;

  console.log(`Syncing ${urls.length} URL(s) to Markdown via ${apiBaseUrl} (concurrency=${concurrency})...`);

  const rawResults = await runPool(urls, concurrency, async (url) => {
    try {
      return await scrapeUrl(url, { apiKey, apiBaseUrl, render, geo });
    } catch (err) {
      return {
        ok: false,
        errorCode: "network_error",
        error: err instanceof Error ? err.message : String(err),
        creditsUsed: 0,
        creditsRemaining: null,
      };
    }
  });

  const records = [];
  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    const relPath = urlToRelativePath(url);
    const outPath = join(DOCS_DIR, relPath);
    const res = rawResults[i] ?? {
      ok: false,
      errorCode: "skipped",
      error: "Skipped after credit exhaustion",
      creditsUsed: 0,
      creditsRemaining: 0,
    };

    totalCreditsUsed += res.creditsUsed ?? 0;
    if (typeof res.creditsRemaining === "number") {
      lastCreditsRemaining = res.creditsRemaining;
    }

    if (res.ok) {
      mkdirSync(dirname(outPath), { recursive: true });
      const doc = buildMarkdownDocument({
        url,
        title: res.title,
        description: res.description,
        statusCode: res.statusCode,
        fetchedAt,
        markdown: res.markdown,
      });
      writeFileSync(outPath, doc, "utf8");
      console.log(`  ✓ ${url} → ${relative(ROOT, outPath)}`);
      records.push({ url, relPath, ok: true, title: res.title });
    } else {
      console.warn(`  ✗ ${url}: [${res.errorCode}] ${res.error}`);
      if (res.creditsExhausted) {
        console.error(`Credits exhausted. Upgrade at ${res.upgradeUrl}`);
      }
      records.push({ url, relPath, ok: false, errorCode: res.errorCode, error: res.error });
    }
  }

  writeIndex(records, fetchedAt);
  writeJobSummary(records, {
    creditsUsed: totalCreditsUsed,
    creditsRemaining: lastCreditsRemaining,
  });

  console.log(
    `Done. ${records.filter((r) => r.ok).length}/${records.length} synced · ` +
      `${totalCreditsUsed} credit(s) used` +
      (lastCreditsRemaining !== null ? ` · ${lastCreditsRemaining} remaining` : "")
  );

  if (records.every((r) => !r.ok)) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
