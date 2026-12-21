/* One-click move of the browser settings from the old finance site (GitHub Pages)
 * to the new one (Vercel). Settings live only in the founder's browser (localStorage,
 * per web address), so they are handed over directly between the two browser windows
 * with postMessage: no database, nothing in a URL, nothing logged.
 *
 * Browser: window.SettingsTransfer.   Node (tests): module.exports.
 *
 * Rules (see test/settings-transfer.test.js):
 *  - only the TRANSFER_KEYS below cross; never the login session or the old Supabase key;
 *  - the sender posts only to the exact new origin and only after a trusted "ready";
 *  - the receiver accepts only the old origin AND its own opener window, shows names
 *    (never values) and writes nothing until the user confirms.
 */
(function (root) {
  'use strict';

  var OLD_ORIGIN = 'https://adsmasters.github.io';
  var NEW_ORIGIN = 'https://management-finance-flame.vercel.app';
  var MAX_VALUE_LENGTH = 20000;

  // key -> readable name (German) and whether the value is a secret
  var META = {
    lexofficeKey:           { label: 'LexOffice API Key', secret: true },
    clockifyKey:            { label: 'Clockify API Key', secret: true },
    clockifyWorkspaceId:    { label: 'Clockify Workspace-ID', secret: false },
    clockifyWorkspaceName:  { label: 'Clockify Workspace-Name', secret: false },
    vacationIcsUrl:         { label: 'Urlaubskalender-Link', secret: true },
    revenueExcludeKeywords: { label: 'Umsatz-Ausschlüsse (Stichwörter)', secret: false },
    revenueMonthlyCapJSON:  { label: 'Monatliche Umsatz-Obergrenzen', secret: false },
    deductHolidays:         { label: 'Feiertage abziehen', secret: false },
    kaHiddenCats:           { label: 'Ausgeblendete Kategorien (Kostenanalyse)', secret: false },
    funnelStageMap:         { label: 'Funnel-Phasen-Zuordnung', secret: false },
    empRevScenario:         { label: 'Mitarbeiter-Umsatz-Szenario', secret: false }
  };
  var TRANSFER_KEYS = Object.keys(META);

  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function isLocal(h) { return h === 'localhost' || h === '127.0.0.1'; }

  // ── hostnames and origins ──────────────────────────────────────────────
  function senderVisible(hostname) { return hostname === 'adsmasters.github.io' || isLocal(hostname); }
  function receiverActive(hostname) { return hostname === 'management-finance-flame.vercel.app' || isLocal(hostname); }
  // Real hosts always use the fixed origins. Only localhost may override them (local testing).
  function resolveOrigins(hostname, override) {
    if (isLocal(hostname) && override && typeof override.oldOrigin === 'string' && typeof override.newOrigin === 'string') {
      return { oldOrigin: override.oldOrigin, newOrigin: override.newOrigin };
    }
    return { oldOrigin: OLD_ORIGIN, newOrigin: NEW_ORIGIN };
  }

  // ── data ───────────────────────────────────────────────────────────────
  function collect(storage) {
    var out = {};
    TRANSFER_KEYS.forEach(function (k) {
      var v = storage.getItem(k);
      if (typeof v === 'string' && v !== '') out[k] = v;
    });
    return out;
  }

  function validate(items) {
    if (!items || typeof items !== 'object' || Array.isArray(items)) return { ok: false, reason: 'format' };
    var keys = Object.keys(items);
    if (!keys.length) return { ok: false, reason: 'empty' };
    var clean = {};
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (!has(META, k)) return { ok: false, reason: 'unknown-key' };
      var v = items[k];
      if (typeof v !== 'string') return { ok: false, reason: 'not-a-string' };
      if (v.length > MAX_VALUE_LENGTH) return { ok: false, reason: 'too-long' };
      clean[k] = v;
    }
    return { ok: true, items: clean };
  }

  function apply(storage, items) {
    Object.keys(items).forEach(function (k) { if (has(META, k)) storage.setItem(k, items[k]); });
  }

  // A message counts only if it comes from exactly the expected origin AND exactly the
  // expected window AND has exactly the expected type.
  function isTrustedMessage(event, expectedOrigin, expectedSource, expectedType) {
    if (!event || !expectedSource || event.source !== expectedSource) return false;
    if (typeof event.origin !== 'string' || event.origin === '' || event.origin !== expectedOrigin) return false;
    var d = event.data;
    if (!d || typeof d !== 'object' || Array.isArray(d)) return false;
    return d.type === expectedType;
  }

  // ── sender (old site) ──────────────────────────────────────────────────
  function createSender(opts) {
    var posted = false, finished = false;
    return {
      handleMessage: function (ev) {
        if (!posted && !finished && isTrustedMessage(ev, opts.newOrigin, opts.popup, 'ready')) {
          var items = collect(opts.storage);
          if (!Object.keys(items).length) { finished = true; if (opts.onEmpty) opts.onEmpty(); return; }
          posted = true;
          opts.popup.postMessage({ type: 'settings', items: items }, opts.newOrigin);
          return;
        }
        if (posted && isTrustedMessage(ev, opts.newOrigin, opts.popup, 'done')) {
          finished = true;
          if (opts.onDone) opts.onDone();
        }
      }
    };
  }

  // ── receiver (new site) ────────────────────────────────────────────────
  function createReceiver(opts) {
    var state = 'waiting', pending = null;
    return {
      state: function () { return state; },
      start: function () {
        if (!opts.opener) { state = 'no-opener'; return; }
        opts.opener.postMessage({ type: 'ready' }, opts.oldOrigin);
      },
      handleMessage: function (ev) {
        if (state !== 'waiting') return;               // only the first valid payload per page load
        if (!isTrustedMessage(ev, opts.oldOrigin, opts.opener, 'settings')) return;
        var v = validate(ev.data.items);
        if (!v.ok) { state = 'rejected'; if (opts.onRejected) opts.onRejected(v.reason); return; }
        pending = v.items;
        state = 'pending';
        var preview = Object.keys(pending).map(function (k) {
          var cur = opts.storage.getItem(k);
          return { key: k, label: META[k].label, secret: META[k].secret, exists: typeof cur === 'string' && cur !== '' };
        });
        if (opts.onPreview) opts.onPreview(preview);   // names only, never values
      },
      confirm: function () {
        if (state !== 'pending') return;
        apply(opts.storage, pending);
        pending = null;
        state = 'applied';
        opts.opener.postMessage({ type: 'done' }, opts.oldOrigin);
        if (opts.onApplied) opts.onApplied();
      },
      cancel: function () {
        if (state !== 'pending') return;
        pending = null;
        state = 'cancelled';
      }
    };
  }

  var api = {
    OLD_ORIGIN: OLD_ORIGIN, NEW_ORIGIN: NEW_ORIGIN, TRANSFER_KEYS: TRANSFER_KEYS,
    senderVisible: senderVisible, receiverActive: receiverActive, resolveOrigins: resolveOrigins,
    collect: collect, validate: validate, apply: apply, isTrustedMessage: isTrustedMessage,
    createSender: createSender, createReceiver: createReceiver
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SettingsTransfer = api;
})(typeof window !== 'undefined' ? window : this);
