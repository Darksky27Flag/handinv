// Moved verbatim out of index.html on 2026-12-11 (PC-Sam) so the page can use a strict content security rule (no inline scripts).
const $ = (id) => document.getElementById(id);
const logLines = [];
function log(msg) {
  const line = new Date().toLocaleTimeString() + '  ' + msg;
  logLines.push(line); $('log').textContent = logLines.join('\n');
}
window.addEventListener('error', (e) => log('ERROR: ' + e.message));
window.addEventListener('unhandledrejection', (e) => log('ERROR: ' + (e.reason && e.reason.message || e.reason)));
function setStat(id, text, good) {
  const el = $(id); el.textContent = text;
  el.className = good === true ? 'ok' : good === false ? 'no' : '';
}

// ---- talk to the SQLite worker ----
let worker, nextId = 1; const waiting = new Map();
function call(action, args) {
  return new Promise((resolve, reject) => {
    const id = nextId++; waiting.set(id, { resolve, reject });
    worker.postMessage({ id, action, args });
  });
}
function startWorker() {
  worker = new Worker('worker.js', { type: 'module' });
  worker.onmessage = (ev) => {
    const { id, ok, data } = ev.data; const w = waiting.get(id); if (!w) return;
    waiting.delete(id); ok ? w.resolve(data) : w.reject(new Error(data));
  };
  worker.onerror = (e) => log('WORKER ERROR: ' + (e.message || 'failed to load'));
}

function showRows(list) {
  $('count').textContent = list.length;
  const ul = $('rows'); ul.textContent = '';
  for (const r of list) {
    const li = document.createElement('li');
    li.textContent = '#' + r.id + '  ' + r.note;
    const s = document.createElement('span'); s.textContent = new Date(r.created).toLocaleString();
    li.appendChild(s); ul.appendChild(li);
  }
}

async function status() {
  const home = window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  setStat('sHome', home ? 'Yes' : 'No (open it from the home-screen icon)', home);
  if (navigator.storage && navigator.storage.persist) {
    try {
      const p = (await navigator.storage.persisted()) || (await navigator.storage.persist());
      setStat('sPersist', p ? 'Yes' : 'Not granted', p);
    } catch (e) { setStat('sPersist', 'Error: ' + e.message, false); }
  } else setStat('sPersist', 'Not supported', false);
  if (navigator.storage && navigator.storage.estimate) {
    const e = await navigator.storage.estimate();
    const mb = (b) => (b / 1048576).toFixed(1) + ' MB';
    setStat('sSpace', mb(e.usage || 0) + ' / ' + ((e.quota || 0) / 1073741824).toFixed(1) + ' GB');
  }
  const net = () => setStat('sNet', navigator.onLine ? 'Online' : 'Offline (Airplane mode?)');
  net(); addEventListener('online', net); addEventListener('offline', net);
}

// Ask a service worker which version it is (sw.js answers with its VERSION).
function swVersion(sw) {
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = (e) => resolve(String(e.data));
    sw.postMessage({ type: 'version' }, [ch.port2]);
    setTimeout(() => resolve('unknown version'), 3000);
  });
}

// Update fingerprint (security plan step 3, 2026-12-11). Computed by THIS (trusted, running) page, never by the new version:
// fetch the new sw.js from the site, read its VERSION + FILES, read those files from the new version's cache
// (the exact bytes that run after "Update now"), and hash them. Sam computes the same thing from the live site
// (Sam/tools/handinv_fingerprint.sh) and writes it to Claude/Logs/HandInv_Fingerprints.md.
// Recipe: lines = "<sha256 hex>  <name>\n" for sw.js, then each FILES entry in order; fingerprint = first 8 hex of sha256(lines).
async function sha256hex(buf) {
  const d = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}
async function updateFingerprint() {
  const res = await fetch('sw.js?fp=' + Date.now(), { cache: 'no-store' });
  if (!res.ok) throw new Error('sw.js ' + res.status);
  const swBytes = await res.arrayBuffer();
  const text = new TextDecoder().decode(swBytes);
  const ver = (text.match(/const VERSION = '([^']+)'/) || [])[1];
  const list = (text.match(/const FILES = \[([\s\S]*?)\];/) || [])[1];
  if (!ver || !list) throw new Error('could not read the new sw.js');
  const files = Array.from(list.matchAll(/'([^']+)'/g), (m) => m[1]);
  if (!(await caches.has(ver))) throw new Error('new version ' + ver + ' is not downloaded');
  const cache = await caches.open(ver);
  let lines = (await sha256hex(swBytes)) + '  sw.js\n';
  for (const f of files) {
    const hit = await cache.match(new URL(f, location.href).href);
    if (!hit) throw new Error('missing from the new version: ' + f);
    lines += (await sha256hex(await hit.arrayBuffer())) + '  ' + f + '\n';
  }
  const fp = (await sha256hex(new TextEncoder().encode(lines))).slice(0, 8);
  return { ver, fp: fp.slice(0, 4) + '·' + fp.slice(4) };
}

// Ask before updating (2026-12-10): show the waiting version; switch only on "Update now".
let updateTapped = false;
async function offerUpdate(sw) {
  const v = await swVersion(sw);
  $('updText').textContent = 'New version: ' + v + '. Running now: ' + $('ver').textContent + '.';
  $('upd').hidden = false;
  log('Update waiting: ' + v);
  $('updFp').textContent = 'Fingerprint: checking...';
  updateFingerprint().then((r) => {
    $('updFp').textContent = 'Fingerprint: ' + r.fp + (r.ver === v ? '' : ' (for ' + r.ver + ', not ' + v + ': tap Later)');
    log('Update fingerprint: ' + r.fp + ' (' + r.ver + ')');
  }).catch((e) => {
    $('updFp').textContent = 'Fingerprint: could not check (' + e.message + '). Tap Later and tell Sam.';
    log('Fingerprint failed: ' + e.message);
  });
  $('updNow').onclick = () => { updateTapped = true; sw.postMessage({ type: 'update' }); };
  $('updLater').onclick = () => { $('upd').hidden = true; log('Update postponed: ' + v); };
}

async function offlineSetup() {
  if (!('serviceWorker' in navigator)) { setStat('sSW', 'Not supported', false); return; }
  try {
    const reg = await navigator.serviceWorker.register('sw.js');
    await navigator.serviceWorker.ready;
    setStat('sSW', 'Yes', true);
    if (navigator.serviceWorker.controller) $('ver').textContent = await swVersion(navigator.serviceWorker.controller);
    // Reload only after Dave tapped "Update now", never on its own.
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (updateTapped) location.reload(); });
    if (reg.waiting && navigator.serviceWorker.controller) offerUpdate(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing; if (!nw) return;
      nw.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(nw);
      });
    });
    if (navigator.onLine) reg.update().catch(() => {});
  } catch (e) { setStat('sSW', 'No: ' + e.message, false); log('Service worker: ' + e.message); }
}

async function main() {
  log('Page loaded. ' + navigator.userAgent);
  status(); offlineSetup();
  try {
    startWorker();
    const info = await call('open');
    setStat('sVer', info.sqlite);
    setStat('sStore', info.storage, info.storage.startsWith('OPFS'));
    log('SQLite ' + info.sqlite + ', storage: ' + info.storage);
    const list = await call('list'); showRows(list); log('Loaded ' + list.length + ' row(s).');
  } catch (e) { setStat('sStore', 'FAILED: ' + e.message, false); log('Open failed: ' + e.message); }
}

$('add').onclick = async () => {
  const note = $('note').value.trim(); if (!note) return;
  try { showRows(await call('add', { note })); $('note').value = ''; log('Added: ' + note); }
  catch (e) { log('Add failed: ' + e.message); }
};
$('note').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('add').click(); });

let clearArmed = false;
$('clear').onclick = async () => {
  if (!clearArmed) { clearArmed = true; $('clear').textContent = 'Tap again to clear';
    $('clear').className = 'danger'; setTimeout(() => { clearArmed = false;
      $('clear').textContent = 'Clear test rows'; $('clear').className = 'ghost'; }, 3000); return; }
  clearArmed = false; $('clear').textContent = 'Clear test rows'; $('clear').className = 'ghost';
  try { showRows(await call('clear')); log('Cleared test rows.'); } catch (e) { log('Clear failed: ' + e.message); }
};

$('export').onclick = async () => {
  try {
    const bytes = await call('exportDb');
    const name = 'handinv-test-' + new Date().toISOString().slice(0, 10) + '.sqlite3';
    const file = new File([bytes], name, { type: 'application/x-sqlite3' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: name });
    } else {
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
    }
    log('Exported ' + name + ' (' + bytes.length + ' bytes)');
  } catch (e) { if (e.name !== 'AbortError') log('Export failed: ' + e.message); }
};

$('copyLog').onclick = async () => {
  try { await navigator.clipboard.writeText(logLines.join('\n')); log('Log copied.'); }
  catch (e) { log('Copy failed: ' + e.message); }
};

main();
