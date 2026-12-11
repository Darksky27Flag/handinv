// Moved verbatim out of onedrive-test.html on 2026-12-11 (PC-Sam) so the page can use a strict content security rule (no inline scripts).
// HandInv Step 2c test. Public code: no secrets, no client data. The client ID is a public identifier.
const CLIENT_ID = '6972e1c2-3577-4a77-9ef2-defa1ab2cf8e';
const SCOPES = ['Files.ReadWrite.AppFolder', 'User.Read'];
const GRAPH = 'https://graph.microsoft.com/v1.0';
const FOLDER = 'signin-test';
const LS_FIRST = 'handinv-test-first-signin';

const $ = (id) => document.getElementById(id);
const logEl = $('log');
function log(msg) {
  const t = new Date().toLocaleTimeString();
  logEl.textContent += t + '  ' + msg + '\n';
  logEl.scrollTop = logEl.scrollHeight;
}
function setStat(id, text, good) {
  const el = $(id); el.textContent = text;
  el.className = good === true ? 'ok' : good === false ? 'no' : '';
}
// Never put the full email in the log (the log may be pasted into a support chat).
function mask(u) {
  if (!u || !u.includes('@')) return 'personal account';
  const [a, d] = u.split('@'); return a.slice(0, 2) + '***@' + d;
}
function stamp(d) {
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}
function deviceLabel() {
  const ua = navigator.userAgent;
  const kind = /iPhone/.test(ua) ? 'iphone' : /iPad/.test(ua) ? 'ipad' : /Windows/.test(ua) ? 'pc' : /Macintosh/.test(ua) ? 'mac' : 'other';
  return kind + (isHome() ? '-app' : '-browser');
}
function isHome() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

let pca = null, account = null;

function refreshButtons() {
  const inOk = !!account;
  $('bWrite').disabled = !inOk; $('bList').disabled = !inOk; $('bOut').disabled = !inOk;
  $('bIn').textContent = inOk ? 'Sign in again' : 'Sign in to OneDrive';
  setStat('sAcct', inOk ? 'Yes: ' + mask(account.username) : 'No', inOk);
  let first = null; try { first = localStorage.getItem(LS_FIRST); } catch (e) {}
  setStat('sFirst', first ? new Date(first).toLocaleString() : '—');
}

// Get a token without bothering the user if possible; tells us whether a new sign-in was needed.
async function getToken() {
  try {
    const r = await pca.acquireTokenSilent({ scopes: SCOPES, account });
    const how = r.fromCache ? 'saved token (no network)' : 'renewed quietly';
    setStat('sSilent', 'OK, ' + how, true);
    log('Token OK: ' + how + ', valid until ' + r.expiresOn.toLocaleTimeString() + '.');
    return r.accessToken;
  } catch (e) {
    const needUser = e instanceof msal.InteractionRequiredAuthError || /interaction_required|login_required|consent_required|no_tokens_found/i.test(e.errorCode || e.message);
    setStat('sSilent', needUser ? 'Needs sign-in again' : 'Error', false);
    log((needUser ? 'SIGN-IN NEEDED AGAIN (quiet renewal failed): ' : 'Token error: ') + (e.errorCode || '') + ' ' + (e.message || e).toString().slice(0, 200));
    if (needUser) {
      log('Going to Microsoft sign-in…');
      await pca.acquireTokenRedirect({ scopes: SCOPES, account });
    }
    throw e;
  }
}

async function graph(method, path, body, type) {
  const token = await getToken();
  const res = await fetch(GRAPH + path, {
    method, headers: Object.assign({ Authorization: 'Bearer ' + token }, type ? { 'Content-Type': type } : {}), body,
  });
  const text = await res.text();
  if (!res.ok) throw new Error('Graph ' + res.status + ': ' + text.slice(0, 300));
  return text ? JSON.parse(text) : null;
}

async function writeFile() {
  $('bWrite').disabled = true;
  try {
    const now = new Date();
    const name = 'test_' + stamp(now) + '_' + deviceLabel() + '.txt';
    const content = 'HandInv OneDrive sign-in test\nWritten: ' + now.toString() + '\nDevice: ' + deviceLabel() + '\n';
    log('Writing ' + name + ' …');
    const item = await graph('PUT', '/me/drive/special/approot:/' + FOLDER + '/' + name + ':/content', content, 'text/plain');
    setStat('sWrote', name + ' (' + item.size + ' bytes)', true);
    log('Written to OneDrive: Apps/HandInv/' + FOLDER + '/' + name + ' (' + item.size + ' bytes).');
    await listFiles();
  } catch (e) { log('Write failed: ' + (e.message || e)); setStat('sWrote', 'Failed (see log)', false); }
  finally { $('bWrite').disabled = !account; }
}

async function listFiles() {
  try {
    const root = await graph('GET', '/me/drive/special/approot?$select=name,webUrl');
    log('App folder on OneDrive is named: ' + root.name);
    const r = await graph('GET', '/me/drive/special/approot:/' + FOLDER + ':/children?$select=name,size,lastModifiedDateTime&$orderby=lastModifiedDateTime desc&$top=20');
    const ul = $('files'); ul.textContent = '';
    for (const f of r.value) {
      const li = document.createElement('li');
      li.textContent = f.name;
      const s = document.createElement('span');
      s.textContent = f.size + ' bytes, ' + new Date(f.lastModifiedDateTime).toLocaleString();
      li.appendChild(s); ul.appendChild(li);
    }
    log('Files in ' + root.name + '/' + FOLDER + ': ' + r.value.length + '.');
  } catch (e) {
    if (/404/.test(e.message)) log('No test folder yet: tap Write test file first.');
    else log('List failed: ' + (e.message || e));
  }
}

async function start() {
  setStat('sHome', isHome() ? 'Yes' : 'No (browser tab)', isHome() ? true : null);
  log('Page loaded. ' + navigator.userAgent);
  if (!window.msal) { setStat('sLib', 'Failed to load', false); log('MSAL library did not load.'); return; }
  setStat('sLib', 'MSAL ' + (msal.version || '?'), true);
  const redirectUri = location.origin + location.pathname;
  pca = new msal.PublicClientApplication({
    auth: { clientId: CLIENT_ID, authority: 'https://login.microsoftonline.com/consumers', redirectUri },
    cache: { cacheLocation: 'localStorage' },
  });
  try {
    await pca.initialize();
    const r = await pca.handleRedirectPromise();
    if (r && r.account) {
      account = r.account; pca.setActiveAccount(account);
      try { if (!localStorage.getItem(LS_FIRST)) localStorage.setItem(LS_FIRST, new Date().toISOString()); } catch (e) {}
      log('Back from Microsoft: signed in as ' + mask(account.username) + '. Permissions: ' + (r.scopes || []).join(', '));
    } else {
      account = pca.getActiveAccount() || pca.getAllAccounts()[0] || null;
      if (account) { pca.setActiveAccount(account); log('Remembered sign-in found for ' + mask(account.username) + '. Checking it…'); }
      else log('Not signed in yet.');
    }
  } catch (e) {
    log('Sign-in error: ' + (e.errorCode || '') + ' ' + (e.message || e).toString().slice(0, 300));
    if (/redirect_uri|AADSTS50011/i.test(e.message || '')) log('This address is not registered in Azure. Use https://darksky27flag.github.io/handinv/onedrive-test.html');
  }
  refreshButtons();
  if (account) { try { await getToken(); } catch (e) {} }
}

$('bIn').onclick = async () => {
  if (!pca) return;
  log('Going to Microsoft sign-in…');
  try { await pca.loginRedirect({ scopes: SCOPES, prompt: 'select_account' }); }
  catch (e) { log('Could not start sign-in: ' + (e.errorCode || '') + ' ' + (e.message || e)); }
};
$('bWrite').onclick = writeFile;
$('bList').onclick = listFiles;
$('bOut').onclick = async () => {
  // Local only: forgets the sign-in on this device (does not sign out of Microsoft everywhere).
  await pca.clearCache({ account });
  try { localStorage.removeItem(LS_FIRST); } catch (e) {}
  account = null; $('files').textContent = '';
  setStat('sSilent', '—'); setStat('sWrote', '—');
  refreshButtons(); log('Sign-in forgotten on this device.');
};
$('bCopy').onclick = async () => {
  try { await navigator.clipboard.writeText(logEl.textContent); $('bCopy').textContent = 'Copied'; }
  catch (e) { $('bCopy').textContent = 'Copy failed'; }
  setTimeout(() => { $('bCopy').textContent = 'Copy'; }, 1500);
};

start();
