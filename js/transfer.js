/* Receiver page (new address): shows what the old site wants to hand over (names only,
 * never values) and writes it to this browser only after the user clicks "Übernehmen".
 * Logic and all checks live in settings-transfer.js. */
(function () {
  'use strict';
  var T = window.SettingsTransfer;
  var statusEl = document.getElementById('status');
  var listEl = document.getElementById('list');
  var actionsEl = document.getElementById('actions');
  var doneLink = document.getElementById('doneLink');

  function say(text, kind) { statusEl.textContent = text; statusEl.className = 'alert alert-' + kind; }

  if (!T.receiverActive(location.hostname)) {
    say('Diese Seite ist nur auf der neuen Adresse aktiv.', 'danger');
    return;
  }

  var storage;
  try { storage = window.localStorage; storage.getItem('x'); }
  catch (e) { say('Der Browser erlaubt hier keine Einstellungen (privater Modus?). Es wurde nichts gespeichert.', 'danger'); return; }

  // Local testing only: origins may be overridden on localhost (ignored on real hosts).
  var override = null;
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
    override = { oldOrigin: storage.getItem('transferOldOrigin'), newOrigin: storage.getItem('transferNewOrigin') };
  }
  var o = T.resolveOrigins(location.hostname, override);

  function showPreview(preview) {
    say('Folgende Einstellungen werden übernommen (Werte werden hier nicht angezeigt):', 'info');
    listEl.textContent = '';
    preview.forEach(function (p) {
      var li = document.createElement('li');
      li.textContent = p.label + ' – ' + (p.secret ? 'gesetzt' : 'vorhanden') + (p.exists ? ' (ersetzt den vorhandenen Wert)' : '');
      listEl.appendChild(li);
    });
    actionsEl.style.display = 'flex';
  }

  var receiver = T.createReceiver({
    opener: window.opener,
    storage: storage,
    oldOrigin: o.oldOrigin,
    onPreview: showPreview,
    onRejected: function () { say('Die Daten wurden abgelehnt (unerwartetes Format). Es wurde nichts gespeichert.', 'danger'); },
    onApplied: function () {
      actionsEl.style.display = 'none';
      listEl.textContent = '';
      say('Fertig. Die Einstellungen sind übernommen. Du kannst dieses Fenster schließen.', 'success');
      doneLink.style.display = 'inline-block';
    }
  });

  window.addEventListener('message', function (ev) { receiver.handleMessage(ev); });
  document.getElementById('acceptBtn').addEventListener('click', function () { receiver.confirm(); });
  document.getElementById('cancelBtn').addEventListener('click', function () {
    receiver.cancel();
    actionsEl.style.display = 'none';
    listEl.textContent = '';
    say('Abgebrochen. Es wurde nichts gespeichert.', 'info');
  });

  receiver.start();
  if (receiver.state() === 'no-opener') {
    say('Diese Seite wird über den Knopf „Einstellungen auf die neue Seite übertragen“ in den Einstellungen der alten Seite geöffnet.', 'danger');
  } else {
    say('Warte auf die alte Seite … Bitte dieses Fenster nicht schließen.', 'info');
  }
})();
