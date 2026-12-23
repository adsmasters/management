// Key migration (Supabase legacy keys retire in early 2027).
// Run:  node --test test/key-migration.test.mjs
// Requirement (written before the change):
//  1. No SERVED file (html in the root, js/**) may contain a legacy Supabase JWT ("eyJ....eyJ....").
//  2. Every built-in fallback after localStorage.getItem('supabaseKey') || ... is Main's publishable key (never empty).
//  3. A key saved earlier in a browser that is a legacy JWT (starts with "eyJ") is dropped on page load, so people
//     are moved to the built-in new key; a saved new key and an empty value are left alone.
//  4. The settings page no longer suggests an "eyJ..." key.
// The publishable key is public by design (safe in browsers when row-level security is on).
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const MAIN_PUBLISHABLE_KEY = "sb_publishable_E5tO2TvBrU8f1s5djnVOOQ_vk1djyAI";
const LEGACY_JWT = /eyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/;

function walk(dir, out = []) {
  for (const n of readdirSync(dir)) {
    if (["node_modules", ".git", "test", ".claude"].includes(n)) continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(html|js)$/.test(n)) out.push(p);
  }
  return out;
}
const served = walk(root);
const rel = (p) => p.slice(root.length + 1);

test("the public key constant looks like a publishable key", () => {
  assert.match(MAIN_PUBLISHABLE_KEY, /^sb_publishable_[A-Za-z0-9_-]{20,}$/);
});

test("no legacy Supabase JWT is left in any served file", () => {
  const bad = served.filter((p) => LEGACY_JWT.test(readFileSync(p, "utf8"))).map(rel);
  assert.deepEqual(bad, [], `legacy key text still in: ${bad.join(", ")}`);
});

test("every built-in fallback for the stored key is the publishable key", () => {
  const re = /localStorage\.getItem\('supabaseKey'\)\s*\|\|\s*(['"])(.*?)\1/g;
  let n = 0;
  const wrong = [];
  for (const p of served) {
    if (/settings\.js$/.test(p)) continue; // only fills the settings input box, empty is correct there
    const t = readFileSync(p, "utf8");
    for (const m of t.matchAll(re)) {
      n++;
      if (m[2] !== MAIN_PUBLISHABLE_KEY) wrong.push(`${rel(p)} -> "${m[2].slice(0, 12)}"`);
    }
  }
  assert.deepEqual(wrong, [], `n=${n} literal fallbacks checked`);
  assert.ok(readFileSync(join(root, "js", "db.js"), "utf8").includes(`DEFAULT_KEY = '${MAIN_PUBLISHABLE_KEY}'`));
});

function runMigrationBlock(stored) {
  const src = readFileSync(join(root, "js", "db.js"), "utf8");
  const m = src.match(/key-migration \(start\)[\s\S]*?\n([\s\S]*?)\/\/ key-migration \(end\)/);
  assert.ok(m, "key-migration block markers missing in js/db.js");
  const store = new Map(Object.entries(stored));
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    removeItem: (k) => store.delete(k),
    setItem: (k, v) => store.set(k, v),
  };
  vm.runInNewContext(m[1], { localStorage });
  return store;
}

test("a saved legacy key (eyJ...) is dropped on load", () => {
  const legacyLike = ["eyJhbGciOiJIUzI1NiJ9", "eyJyb2xlIjoiYW5vbiJ9", "c2lnbmF0dXJlc2lnbmF0dXJl"].join("."); // built at run time so repo scans do not flag it
  assert.equal(runMigrationBlock({ supabaseKey: legacyLike }).has("supabaseKey"), false);
});

test("a saved new key and the saved URL are kept", () => {
  const s = runMigrationBlock({ supabaseKey: MAIN_PUBLISHABLE_KEY, supabaseUrl: "https://x.supabase.co" });
  assert.equal(s.get("supabaseKey"), MAIN_PUBLISHABLE_KEY);
  assert.equal(s.get("supabaseUrl"), "https://x.supabase.co");
});

test("nothing saved stays nothing saved (no crash)", () => {
  assert.equal(runMigrationBlock({}).size, 0);
});

test("the settings page no longer suggests an eyJ key", () => {
  const t = readFileSync(join(root, "settings.html"), "utf8");
  assert.ok(!/placeholder="eyJ/.test(t));
});
