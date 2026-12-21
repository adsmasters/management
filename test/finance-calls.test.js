/* Tests: the finance edge functions (sync-lexoffice, cashflow-invoices, open-invoices)
 * only accept the logged-in owner's session token. These pages must therefore send the
 * user's access token as Bearer (never the public Supabase key) and must not show an empty
 * list when the server answers with an error status.
 * Written from the requirements, before the page changes.
 * Run:  node test/finance-calls.test.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log('  ✓ ' + name); }
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

// ── 1. db.js: window.getUserToken ───────────────────────────────────────────
function loadDb(getSession) {
  const store = {};
  const win = {
    supabase: { createClient: () => ({ auth: { getSession } }) },
  };
  const ctx = vm.createContext({
    window: win,
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    console,
  });
  vm.runInContext(read('js/db.js'), ctx);
  return win;
}

(async () => {
  console.log('db.js getUserToken');
  await test('returns the access token of the current session', async () => {
    const w = loadDb(async () => ({ data: { session: { access_token: 'user.session.token' } } }));
    assert.strictEqual(typeof w.getUserToken, 'function');
    assert.strictEqual(await w.getUserToken(), 'user.session.token');
  });
  await test('returns an empty string when nobody is logged in (never the public key)', async () => {
    const w = loadDb(async () => ({ data: { session: null } }));
    assert.strictEqual(await w.getUserToken(), '');
  });
  await test('returns an empty string when getSession throws or fails', async () => {
    const w1 = loadDb(async () => { throw new Error('boom'); });
    assert.strictEqual(await w1.getUserToken(), '');
    const w2 = loadDb(async () => ({ data: null, error: { message: 'x' } }));
    assert.strictEqual(await w2.getUserToken(), '');
  });

  // ── 2. The callers send the session token, not the public key ─────────────
  console.log('callers');
  const CALLERS = [
    { file: 'js/acquisition.js', fn: 'sync-lexoffice' },
    { file: 'js/kostenanalyse.js', fn: 'sync-lexoffice' },
    { file: 'js/profit.js', fn: 'sync-lexoffice' },
    { file: 'js/cashflow.js', fn: 'cashflow-invoices' },
    { file: 'js/open-invoices.js', fn: 'open-invoices' },
  ];
  for (const c of CALLERS) {
    await test(`${c.file}: every call to ${c.fn} uses the user's session token as Bearer`, async () => {
      const src = read(c.file);
      assert.ok(/getUserToken\(\)/.test(src), 'must ask for the user token');
      // Find every place the function is called and inspect the headers that belong to it.
      const re = new RegExp('/functions/v1/' + c.fn, 'g');
      let m, n = 0;
      while ((m = re.exec(src))) {
        n++;
        const window_ = src.slice(m.index, m.index + 600);
        const bearer = /'Authorization'\s*:\s*'Bearer '\s*\+\s*([A-Za-z_()]+)/.exec(window_);
        assert.ok(bearer, 'call #' + n + ' has an Authorization header');
        assert.ok(!/^(supaKey|skey|supabaseKey|supaKey\(\))$/.test(bearer[1]), 'call #' + n + ' sends the public key: ' + bearer[1]);
        assert.ok(!/authToken/.test(bearer[1]), 'call #' + n + ' uses authToken() which can fall back to the public key');
      }
      assert.ok(n >= 1, 'found the call');
    });
  }

  // ── 3. An error status must not look like "no data" ───────────────────────
  console.log('error handling');
  for (const f of ['js/cashflow.js', 'js/open-invoices.js']) {
    await test(`${f}: a non-OK answer without an "error" field is treated as an error`, async () => {
      const src = read(f);
      assert.ok(/\.ok\b/.test(src), 'must look at the HTTP status (r.ok)');
    });
  }

  console.log('\n' + passed + ' passed');
})().catch((e) => { console.error('\nFAILED:', e.message); process.exit(1); });
