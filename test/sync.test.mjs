import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  buildMarkdownDocument,
  loadDotEnv,
  parseUrlsFile,
  resolveApiKey,
  scrapeUrl,
  urlToRelativePath,
} from "../sync.mjs";

const fakeKey = "test-key"; // not a real key: every fetch below is stubbed
const apiBaseUrl = "https://api.example.test";

function jsonResponse(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

// Sets env vars for one test (undefined unsets) and restores them afterwards.
function withEnv(t, values) {
  const saved = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]));
  const apply = (entries) => {
    for (const [name, value] of Object.entries(entries)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  };
  apply(values);
  t.after(() => apply(saved));
}

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), "urls-to-markdown-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("fetch is blocked unless a test stubs it", async () => {
  await assert.rejects(() => fetch("https://example.invalid/"), /network blocked in tests/);
});

test("parseUrlsFile skips comments and blank lines, trims and de-duplicates", () => {
  const text = "# a comment\n\nhttps://a.example/\r\n  https://b.example/x  \nhttps://a.example/\n";
  assert.deepEqual(parseUrlsFile(text), ["https://a.example/", "https://b.example/x"]);
});

test("urlToRelativePath maps a URL to <host>/<slug>.md", () => {
  assert.equal(urlToRelativePath("https://betterfetch.co"), join("betterfetch.co", "index.md"));
  assert.equal(
    urlToRelativePath("https://news.ycombinator.com/newsguidelines.html"),
    join("news.ycombinator.com", "newsguidelines.md"),
  );
  assert.equal(
    urlToRelativePath("https://www.Example.com/Docs/Getting_Started/"),
    join("example.com", "docs-getting_started.md"),
  );
  assert.equal(
    urlToRelativePath("https://example.com/search?q=Hello&page=2"),
    join("example.com", "search-q-hello-page-2.md"),
  );
});

test("buildMarkdownDocument writes YAML frontmatter with quoted strings", () => {
  const doc = buildMarkdownDocument({
    url: "https://example.com",
    title: 'Say "hi"',
    description: null,
    statusCode: 200,
    fetchedAt: "2026-12-09T00:00:00.000Z",
    markdown: "  # Hi\n",
  });
  assert.equal(
    doc,
    [
      "---",
      'title: "Say \\"hi\\""',
      'source_url: "https://example.com"',
      'fetched_at: "2026-12-09T00:00:00.000Z"',
      "status_code: 200",
      "---",
      "",
      "# Hi",
      "",
    ].join("\n"),
  );
});

test("loadDotEnv reads KEY=value lines without overriding the environment", (t) => {
  const file = join(tempDir(t), ".env");
  writeFileSync(
    file,
    '# comment\nURLS_TO_MARKDOWN_TEST_A="quoted value"\nURLS_TO_MARKDOWN_TEST_B=from-file\nnot a pair\n',
  );
  withEnv(t, { URLS_TO_MARKDOWN_TEST_A: undefined, URLS_TO_MARKDOWN_TEST_B: "from-env" });

  loadDotEnv(file);

  assert.equal(process.env.URLS_TO_MARKDOWN_TEST_A, "quoted value");
  assert.equal(process.env.URLS_TO_MARKDOWN_TEST_B, "from-env");
});

test("resolveApiKey prefers BETTERFETCH_API_KEY, then ~/.betterfetch/credentials.json", (t) => {
  const home = tempDir(t);
  withEnv(t, { HOME: home, BETTERFETCH_API_KEY: undefined });
  assert.equal(resolveApiKey(), null);

  mkdirSync(join(home, ".betterfetch"));
  writeFileSync(join(home, ".betterfetch", "credentials.json"), JSON.stringify({ apiKey: " from-file " }));
  assert.equal(resolveApiKey(), "from-file");

  process.env.BETTERFETCH_API_KEY = " from-env ";
  assert.equal(resolveApiKey(), "from-env");
});

test("scrapeUrl posts to /api/v1/scrape and returns the page", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", async () =>
    jsonResponse(
      200,
      { success: true, data: { markdown: "# Example", metadata: { title: "Example", statusCode: 200 } } },
      { "x-betterfetch-credits-used": "1", "x-betterfetch-credits-remaining": "1499" },
    ),
  );

  const result = await scrapeUrl("https://example.com", { apiKey: fakeKey, apiBaseUrl });

  assert.deepEqual(result, {
    ok: true,
    title: "Example",
    description: null,
    statusCode: 200,
    markdown: "# Example",
    creditsUsed: 1,
    creditsRemaining: 1499,
  });
  assert.equal(fetchMock.mock.callCount(), 1);
  const [url, init] = fetchMock.mock.calls[0].arguments;
  assert.equal(url, `${apiBaseUrl}/api/v1/scrape`);
  assert.equal(init.method, "POST");
  assert.equal(init.headers.Authorization, `Bearer ${fakeKey}`);
  assert.deepEqual(JSON.parse(init.body), {
    url: "https://example.com",
    formats: ["markdown"],
    onlyMainContent: true,
    render: false,
    mode: "generic",
    timeout: 45_000,
  });
});

test("scrapeUrl reports exhausted credits on HTTP 402", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    jsonResponse(402, { detail: { error: "Out of credits", upgradeUrl: "https://betterfetch.co/dashboard?tab=billing" } }),
  );

  const result = await scrapeUrl("https://example.com", { apiKey: fakeKey, apiBaseUrl });

  assert.equal(result.ok, false);
  assert.equal(result.creditsExhausted, true);
  assert.equal(result.errorCode, "credits_exhausted");
  assert.equal(result.error, "Out of credits");
  assert.equal(result.creditsUsed, 0);
});

test("scrapeUrl returns the API's error code when a scrape fails", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    jsonResponse(502, { success: false, errorCode: "upstream_blocked", error: "Blocked by the site" }),
  );

  const result = await scrapeUrl("https://example.com", { apiKey: fakeKey, apiBaseUrl });

  assert.deepEqual(result, {
    ok: false,
    errorCode: "upstream_blocked",
    error: "Blocked by the site",
    creditsUsed: 0,
    creditsRemaining: null,
  });
});
