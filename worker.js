// HandInv test v0.1: SQLite runs here, in a background worker, so it can use
// the phone's private file storage (OPFS "SAH pool", which needs no special server headers).
import sqlite3InitModule from './vendor/sqlite-wasm/index.mjs';

const DB_FILE = '/handinv-test.sqlite3';
let sqlite3, pool, db, storage = 'none';

function reply(id, ok, data) { postMessage({ id, ok, data }); }

async function open() {
  sqlite3 = await sqlite3InitModule();
  try {
    pool = await sqlite3.installOpfsSAHPoolVfs({ name: 'handinv-pool' });
    db = new pool.OpfsSAHPoolDb(DB_FILE);
    storage = 'OPFS (saved on this device)';
  } catch (e) {
    db = new sqlite3.oo1.DB(':memory:', 'c');
    storage = 'MEMORY ONLY (will NOT survive closing): ' + (e && e.message ? e.message : e);
  }
  db.exec(`CREATE TABLE IF NOT EXISTS test_rows(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    note TEXT NOT NULL,
    created TEXT NOT NULL)`);
  return { sqlite: sqlite3.version.libVersion, storage };
}

function rows() {
  return db.selectObjects('SELECT id, note, created FROM test_rows ORDER BY id DESC');
}

const actions = {
  open,
  list: async () => rows(),
  add: async ({ note }) => {
    db.exec({ sql: 'INSERT INTO test_rows(note, created) VALUES(?, ?)',
              bind: [String(note).slice(0, 200), new Date().toISOString()] });
    return rows();
  },
  clear: async () => { db.exec('DELETE FROM test_rows'); return rows(); },
  exportDb: async () => {
    if (!pool) throw new Error('Nothing to export: database is in memory only');
    return pool.exportFile(DB_FILE); // Uint8Array of the .sqlite3 file
  },
};

onmessage = async (ev) => {
  const { id, action, args } = ev.data || {};
  try {
    if (!actions[action]) throw new Error('Unknown action ' + action);
    reply(id, true, await actions[action](args || {}));
  } catch (e) {
    reply(id, false, (e && e.message) ? e.message : String(e));
  }
};
