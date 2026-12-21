/* Tests for the one-click settings transfer (old finance site -> new finance site).
 * Written from the requirements, BEFORE the code:
 *  - only a fixed list of settings may cross, never the login session or the old Supabase key;
 *  - the sender posts only to the exact new origin and only after a trusted "ready";
 *  - the receiver accepts only the old origin + its opener window, shows names (never values)
 *    and writes nothing until the user confirms;
 *  - no setting value ever reaches the console.
 * Run:  node test/settings-transfer.test.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const T = require('../js/settings-transfer.js');

const OLD = 'https://adsmasters.github.io';
const NEW = 'https://management-finance-flame.vercel.app';
let passed = 0;
function test(name, fn) { fn(); passed++; console.log('  ✓ ' + name); }
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

function fakeStorage(init) {
  const m = Object.assign({}, init || {});
  const writes = [];
  return {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); writes.push(k); },
    _m: m, writes,
  };
}
function fakeWin() {
  const posts = [];
  return { postMessage: (msg, target) => posts.push({ msg, target }), posts };
}

const ALL_KEYS = ['lexofficeKey', 'clockifyKey', 'clockifyWorkspaceId', 'clockifyWorkspaceName', 'vacationIcsUrl',
  'revenueExcludeKeywords', 'revenueMonthlyCapJSON', 'deductHolidays', 'kaHiddenCats', 'funnelStageMap', 'empRevScenario'];

console.log('constants');
test('origins and whitelist are exactly as agreed', () => {
  assert.strictEqual(T.OLD_ORIGIN, OLD);
  assert.strictEqual(T.NEW_ORIGIN, NEW);
  assert.deepStrictEqual(T.TRANSFER_KEYS.slice().sort(), ALL_KEYS.slice().sort());
});

console.log('collect');
test('collects only whitelisted, non-empty settings', () => {
  const init = { sb_dummy: 'x', 'sb-lgrnmiszhhahfcmctmwo-auth-token': 'SESSION', supabaseKey: 'OLDKEY', supabaseUrl: 'U',
    cashflowInvoices: '[]', kaLexSyncedAt: 'd', hrGcalSyncedAt: 'd', lexofficeKey: '', clockifyKey: 'CK', revenueExcludeKeywords: 'a\nb' };
  const out = T.collect(fakeStorage(init));
  assert.deepStrictEqual(out, { clockifyKey: 'CK', revenueExcludeKeywords: 'a\nb' });
});
test('collects nothing from an empty storage', () => {
  assert.deepStrictEqual(T.collect(fakeStorage({})), {});
});

console.log('validate');
test('accepts a valid payload and returns a clean copy', () => {
  const r = T.validate({ lexofficeKey: 'k', empRevScenario: 's' });
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.items, { lexofficeKey: 'k', empRevScenario: 's' });
});
test('rejects non-objects, arrays and empty payloads', () => {
  [null, undefined, 'x', 5, [], [['lexofficeKey', 'k']], {}].forEach((p) => assert.strictEqual(T.validate(p).ok, false, JSON.stringify(p)));
});
test('rejects unknown keys (the whole message)', () => {
  assert.strictEqual(T.validate({ lexofficeKey: 'k', supabaseKey: 'x' }).ok, false);
  assert.strictEqual(T.validate({ 'sb-lgrnmiszhhahfcmctmwo-auth-token': 'x' }).ok, false);
  assert.strictEqual(T.validate(JSON.parse('{"__proto__": {"lexofficeKey": "k"}}')).ok, false);
  assert.strictEqual(T.validate({ constructor: 'x' }).ok, false);
});
test('rejects non-string values', () => {
  [5, true, null, {}, [], undefined].forEach((v) => assert.strictEqual(T.validate({ lexofficeKey: v }).ok, false, String(v)));
});
test('size limit: 20,000 characters ok, 20,001 rejected', () => {
  assert.strictEqual(T.validate({ funnelStageMap: 'a'.repeat(20000) }).ok, true);
  assert.strictEqual(T.validate({ funnelStageMap: 'a'.repeat(20001) }).ok, false);
});

console.log('isTrustedMessage');
const win = fakeWin();
const good = { origin: OLD, source: win, data: { type: 'settings', items: {} } };
test('accepts exact origin + exact source + exact type', () => {
  assert.strictEqual(T.isTrustedMessage(good, OLD, win, 'settings'), true);
});
test('rejects wrong or look-alike origins', () => {
  ['null', '', NEW, OLD + '.evil.com', 'http://adsmasters.github.io', OLD + ':8443', OLD + '/', 'https://evil-adsmasters.github.io', 'https://ADSMASTERS.github.io', undefined].forEach((o) =>
    assert.strictEqual(T.isTrustedMessage(Object.assign({}, good, { origin: o }), OLD, win, 'settings'), false, String(o)));
});
test('rejects another window as source (or none)', () => {
  assert.strictEqual(T.isTrustedMessage(Object.assign({}, good, { source: fakeWin() }), OLD, win, 'settings'), false);
  assert.strictEqual(T.isTrustedMessage(Object.assign({}, good, { source: null }), OLD, win, 'settings'), false);
  assert.strictEqual(T.isTrustedMessage(good, OLD, null, 'settings'), false);
});
test('rejects wrong type or malformed data', () => {
  assert.strictEqual(T.isTrustedMessage(Object.assign({}, good, { data: { type: 'ready' } }), OLD, win, 'settings'), false);
  [null, undefined, 'settings', 5, []].forEach((d) => assert.strictEqual(T.isTrustedMessage(Object.assign({}, good, { data: d }), OLD, win, 'settings'), false, String(d)));
});

console.log('hostname gating');
test('sender card only on the old host (and localhost for testing)', () => {
  ['adsmasters.github.io', 'localhost', '127.0.0.1'].forEach((h) => assert.strictEqual(T.senderVisible(h), true, h));
  ['management-finance-flame.vercel.app', 'evil.github.io', 'adsmasters.github.io.evil.com', 'github.io', ''].forEach((h) => assert.strictEqual(T.senderVisible(h), false, h));
});
test('receiver only on the new host (and localhost for testing)', () => {
  ['management-finance-flame.vercel.app', 'localhost', '127.0.0.1'].forEach((h) => assert.strictEqual(T.receiverActive(h), true, h));
  ['adsmasters.github.io', 'evil.vercel.app', 'management-finance-flame.vercel.app.evil.com'].forEach((h) => assert.strictEqual(T.receiverActive(h), false, h));
});
test('origins can be overridden on localhost only', () => {
  const ov = { oldOrigin: 'http://localhost:8001', newOrigin: 'http://localhost:8002' };
  assert.deepStrictEqual(T.resolveOrigins('localhost', ov), ov);
  assert.deepStrictEqual(T.resolveOrigins('127.0.0.1', ov), ov);
  const evil = { oldOrigin: 'https://evil.example', newOrigin: 'https://evil.example' };
  assert.deepStrictEqual(T.resolveOrigins('adsmasters.github.io', evil), { oldOrigin: OLD, newOrigin: NEW });
  assert.deepStrictEqual(T.resolveOrigins('management-finance-flame.vercel.app', evil), { oldOrigin: OLD, newOrigin: NEW });
  assert.deepStrictEqual(T.resolveOrigins('localhost', undefined), { oldOrigin: OLD, newOrigin: NEW });
});

console.log('sender protocol');
function mkSender(init) {
  const popup = fakeWin(); const storage = fakeStorage(init);
  const events = [];
  const s = T.createSender({ popup, storage, newOrigin: NEW,
    onDone: () => events.push('done'), onEmpty: () => events.push('empty') });
  return { s, popup, storage, events };
}
const SECRET = 'SECRET-VALUE-123';
test('posts nothing before a trusted ready', () => {
  const { popup } = mkSender({ lexofficeKey: SECRET });
  assert.strictEqual(popup.posts.length, 0);
});
test('ignores ready from wrong origin or wrong window', () => {
  const { s, popup } = mkSender({ lexofficeKey: SECRET });
  s.handleMessage({ origin: 'https://evil.example', source: popup, data: { type: 'ready' } });
  s.handleMessage({ origin: NEW, source: fakeWin(), data: { type: 'ready' } });
  s.handleMessage({ origin: NEW, source: null, data: { type: 'ready' } });
  assert.strictEqual(popup.posts.length, 0);
});
test('trusted ready -> exactly one post, to the exact new origin, never "*"', () => {
  const { s, popup } = mkSender({ lexofficeKey: SECRET, clockifyKey: 'CK', supabaseKey: 'OLDKEY' });
  s.handleMessage({ origin: NEW, source: popup, data: { type: 'ready' } });
  s.handleMessage({ origin: NEW, source: popup, data: { type: 'ready' } });
  assert.strictEqual(popup.posts.length, 1);
  assert.strictEqual(popup.posts[0].target, NEW);
  assert.deepStrictEqual(popup.posts[0].msg, { type: 'settings', items: { lexofficeKey: SECRET, clockifyKey: 'CK' } });
});
test('nothing to send -> posts nothing and reports empty', () => {
  const { s, popup, events } = mkSender({ supabaseKey: 'OLDKEY' });
  s.handleMessage({ origin: NEW, source: popup, data: { type: 'ready' } });
  assert.strictEqual(popup.posts.length, 0);
  assert.deepStrictEqual(events, ['empty']);
});
test('done is accepted only after posting and only from the trusted window', () => {
  const { s, popup, events } = mkSender({ lexofficeKey: SECRET });
  s.handleMessage({ origin: NEW, source: popup, data: { type: 'done' } });       // before posting
  assert.deepStrictEqual(events, []);
  s.handleMessage({ origin: NEW, source: popup, data: { type: 'ready' } });
  s.handleMessage({ origin: 'https://evil.example', source: popup, data: { type: 'done' } });
  assert.deepStrictEqual(events, []);
  s.handleMessage({ origin: NEW, source: popup, data: { type: 'done' } });
  assert.deepStrictEqual(events, ['done']);
});

console.log('receiver protocol');
function mkReceiver(init) {
  const opener = fakeWin(); const storage = fakeStorage(init);
  const events = [];
  const r = T.createReceiver({ opener, storage, oldOrigin: OLD, onPreview: (p) => events.push(['preview', p]), onRejected: () => events.push(['rejected']), onApplied: () => events.push(['applied']) });
  return { r, opener, storage, events };
}
const msg = (items, o) => ({ origin: (o && o.origin) || OLD, source: (o && o.source), data: { type: 'settings', items } });
test('start() tells the opener "ready" at the old origin only', () => {
  const { r, opener } = mkReceiver({});
  r.start();
  assert.deepStrictEqual(opener.posts, [{ msg: { type: 'ready' }, target: OLD }]);
});
test('start() without an opener does not crash and posts nothing', () => {
  const storage = fakeStorage({});
  const r = T.createReceiver({ opener: null, storage, oldOrigin: OLD, onPreview() {}, onRejected() {}, onApplied() {} });
  r.start();
  assert.strictEqual(r.state(), 'no-opener');
});
test('valid message -> preview with names only, nothing written yet', () => {
  const { r, opener, storage, events } = mkReceiver({ clockifyKey: 'OLD-EXISTING' });
  r.handleMessage(msg({ lexofficeKey: SECRET, clockifyKey: 'NEWCK', revenueExcludeKeywords: 'x' }, { source: opener }));
  assert.strictEqual(storage.writes.length, 0);
  assert.strictEqual(r.state(), 'pending');
  const preview = events[0][1];
  assert.deepStrictEqual(preview.map((p) => [p.key, p.secret, p.exists]).sort(),
    [['clockifyKey', true, true], ['lexofficeKey', true, false], ['revenueExcludeKeywords', false, false]].sort());
  assert.ok(JSON.stringify(preview).indexOf(SECRET) === -1 && JSON.stringify(preview).indexOf('NEWCK') === -1, 'preview must not contain values');
});
test('untrusted origin / window / type is ignored', () => {
  const { r, opener, storage } = mkReceiver({});
  r.handleMessage(msg({ lexofficeKey: SECRET }, { origin: 'https://evil.example', source: opener }));
  r.handleMessage(msg({ lexofficeKey: SECRET }, { source: fakeWin() }));
  r.handleMessage({ origin: OLD, source: opener, data: { type: 'other', items: { lexofficeKey: SECRET } } });
  assert.strictEqual(r.state(), 'waiting');
  r.confirm();
  assert.strictEqual(storage.writes.length, 0);
});
test('invalid payload is rejected as a whole and nothing can be confirmed', () => {
  const { r, opener, storage, events } = mkReceiver({});
  r.handleMessage(msg({ lexofficeKey: 'k', supabaseKey: 'OLDKEY' }, { source: opener }));
  assert.strictEqual(r.state(), 'rejected');
  assert.deepStrictEqual(events.map((e) => e[0]), ['rejected']);
  r.confirm();
  assert.strictEqual(storage.writes.length, 0);
});
test('confirm writes only the validated items, overwrites existing, and tells the opener once', () => {
  const { r, opener, storage, events } = mkReceiver({ clockifyKey: 'OLD', unrelated: 'keep' });
  r.handleMessage(msg({ lexofficeKey: SECRET, clockifyKey: 'NEWCK' }, { source: opener }));
  r.confirm();
  r.confirm();
  assert.strictEqual(storage._m.lexofficeKey, SECRET);
  assert.strictEqual(storage._m.clockifyKey, 'NEWCK');
  assert.strictEqual(storage._m.unrelated, 'keep');
  assert.deepStrictEqual(storage.writes.sort(), ['clockifyKey', 'lexofficeKey']);
  assert.deepStrictEqual(opener.posts.filter((p) => p.msg.type === 'done'), [{ msg: { type: 'done' }, target: OLD }]);
  assert.strictEqual(r.state(), 'applied');
  assert.ok(events.some((e) => e[0] === 'applied'));
});
test('cancel writes nothing and later confirm does nothing', () => {
  const { r, opener, storage } = mkReceiver({});
  r.handleMessage(msg({ lexofficeKey: SECRET }, { source: opener }));
  r.cancel();
  r.confirm();
  assert.strictEqual(storage.writes.length, 0);
  assert.strictEqual(r.state(), 'cancelled');
});
test('only the first valid payload per page load is accepted', () => {
  const { r, opener, storage } = mkReceiver({});
  r.handleMessage(msg({ lexofficeKey: 'FIRST' }, { source: opener }));
  r.handleMessage(msg({ lexofficeKey: 'SECOND' }, { source: opener }));
  r.confirm();
  assert.strictEqual(storage._m.lexofficeKey, 'FIRST');
});

console.log('no values in the console');
test('a full transfer never logs a setting value', () => {
  const logged = [];
  const saved = {};
  ['log', 'info', 'warn', 'error', 'debug'].forEach((m) => { saved[m] = console[m]; console[m] = function () { logged.push(Array.prototype.slice.call(arguments).join(' ')); }; });
  try {
    const { s, popup } = mkSender({ lexofficeKey: SECRET, clockifyKey: 'CKSECRET' });
    s.handleMessage({ origin: NEW, source: popup, data: { type: 'ready' } });
    const { r, opener } = mkReceiver({});
    r.start();
    r.handleMessage(msg(popup.posts[0].msg.items, { source: opener }));
    r.handleMessage(msg({ lexofficeKey: 'x', bad: 'BADSECRET' }, { source: opener }));
    r.confirm();
  } finally { Object.keys(saved).forEach((m) => { console[m] = saved[m]; }); }
  assert.ok(!logged.join('\n').match(/SECRET/), 'a value reached the console');
});

console.log('files');
const NEWJS = ['js/settings-transfer.js', 'js/transfer.js', 'js/transfer-sender.js'];
test('new scripts never post to "*" and never use innerHTML or console', () => {
  NEWJS.forEach((f) => {
    const src = read(f);
    assert.ok(!/postMessage\([^)]*['"]\*['"]/.test(src), f + ' posts to *');
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(src), f + ' injects HTML');
    assert.ok(!/console\./.test(src), f + ' uses console');
  });
});
test('settings page never puts a stored/transferred workspace name into innerHTML', () => {
  // clockifyWorkspaceName can arrive through the transfer, so it must only ever be shown as text.
  const src = read('js/settings.js');
  assert.ok(!/innerHTML[^;\n]*(wName|ws\.name|clockifyWorkspaceName)/.test(src), 'workspace name concatenated into innerHTML');
});
test('settings.html has the sender card and loads the scripts with a version', () => {
  const h = read('settings.html');
  assert.ok(h.indexOf('Einstellungen auf die neue Seite übertragen') !== -1);
  assert.ok(/js\/settings-transfer\.js\?v=\w+/.test(h));
  assert.ok(/js\/settings\.js\?v=\w+/.test(h));
  assert.ok(/js\/transfer-sender\.js\?v=\w+/.test(h));
  assert.ok(/id="transferCard"[^>]*display:none/.test(h), 'card must be hidden by default');
});
test('transfer.html exists, loads the scripts and has no login guard', () => {
  const h = read('transfer.html');
  assert.ok(/js\/settings-transfer\.js\?v=\w+/.test(h) && /js\/transfer\.js\?v=\w+/.test(h));
  assert.ok(h.indexOf('js/auth.js') === -1, 'must not need a login');
  assert.ok(/noindex/.test(h));
});

console.log('\n' + passed + ' passed');
