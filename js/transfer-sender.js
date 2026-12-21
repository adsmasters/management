/* Sender (old address only): the "Einstellungen auf die neue Seite übertragen" button on the
 * settings page. Opens the receiver page of the new address and hands the settings over
 * with postMessage. Logic and all checks live in settings-transfer.js. */
(function () {
  'use strict';
  var T = window.SettingsTransfer;
  var card = document.getElementById('transferCard');
  if (!card || !T.senderVisible(location.hostname)) return;   // card stays hidden elsewhere

  var btn = document.getElementById('transferBtn');
  var statusEl = document.getElementById('transferStatus');
  function say(text, color) { statusEl.textContent = text; statusEl.style.color = color || ''; }

  // Local testing only: origins may be overridden on localhost (ignored on real hosts).
  var override = null;
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
    override = { oldOrigin: localStorage.getItem('transferOldOrigin'), newOrigin: localStorage.getItem('transferNewOrigin') };
  }
  var o = T.resolveOrigins(location.hostname, override);
  card.style.display = '';

  var sender = null;
  btn.addEventListener('click', function () {
    var popup = window.open(o.newOrigin + '/transfer.html', 'settingsTransfer', 'width=600,height=640');
    if (!popup) { say('Pop-up blockiert – bitte Pop-ups für diese Seite erlauben und noch einmal klicken.', '#b91c1c'); return; }
    sender = T.createSender({
      popup: popup,
      storage: window.localStorage,
      newOrigin: o.newOrigin,
      onDone: function () { say('Übertragen ✓', '#047857'); },
      onEmpty: function () { say('Keine Einstellungen zum Übertragen gefunden.', '#b91c1c'); }
    });
    say('Fenster geöffnet – bitte dort auf „Übernehmen“ klicken.', '');
  });

  window.addEventListener('message', function (ev) { if (sender) sender.handleMessage(ev); });
})();
