import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");

// The code in this repo: sync.mjs and the tests. docs/ holds synced web pages,
// which may quote these words, so it is not scanned.
const codeFiles = [
  "sync.mjs",
  ...readdirSync(new URL("test/", root), { recursive: true })
    .filter((name) => /\.[cm]?js$/.test(name))
    .map((name) => `test/${name.replaceAll("\\", "/")}`),
];

test("no inline lint or type suppressions in the code", () => {
  // Written with [-] so this file does not match its own pattern.
  const suppression = /(?:es|ox)lint[-]disable|@ts[-](?:ignore|expect-error|nocheck)/;
  const found = codeFiles.flatMap((file) =>
    read(file)
      .split("\n")
      .flatMap((text, index) => (suppression.test(text) ? [`${file}:${index + 1}: ${text.trim()}`] : [])),
  );
  assert.deepEqual(found, [], "fix the code instead, or turn the rule off in config with a reason");
});

test("sync.mjs needs no npm install: Node built-ins only, no dependencies", () => {
  const pkg = JSON.parse(read("package.json"));
  for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
    assert.deepEqual(Object.keys(pkg[field] ?? {}), [], `package.json ${field} must stay empty`);
  }
  const specifiers = [
    ...read("sync.mjs").matchAll(/\bfrom\s*["']([^"']+)["']|\bimport\s*\(?\s*["']([^"']+)["']/g),
  ].map((match) => match[1] ?? match[2]);
  assert.ok(specifiers.length > 0, "found no imports in sync.mjs");
  assert.deepEqual(
    specifiers.filter((specifier) => !specifier.startsWith("node:")),
    [],
    "sync.mjs may import only node: built-ins",
  );
});
