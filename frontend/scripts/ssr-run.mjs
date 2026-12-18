/* Minimal browser shims so the zustand-persist store can initialise in Node. */
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};
globalThis.matchMedia = globalThis.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));

const { run } = await import(new URL('../ssrout/ssr-smoke.mjs', import.meta.url));
const failures = run();
if (failures.length) {
  console.error('\nSSR FAILURES:\n' + failures.join('\n'));
  process.exit(1);
}
console.log('\nSSR smoke: all pages rendered');
