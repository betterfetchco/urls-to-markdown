// Preloaded into every test process by `npm run verify` (node --import), so a
// test that does not stub fetch fails instead of calling the BetterFetch API and
// spending credits. Stub it per test: t.mock.method(globalThis, "fetch", ...).
globalThis.fetch = async (input) => {
  throw new Error(`network blocked in tests (stub fetch to call ${String(input)})`);
};
