// storage.js — IndexedDB access. No UI code. Every operation runs inside a transaction
// and resolves only when the transaction has COMMITTED (tx.oncomplete).

export const DB_NAME = 'kirana-assistant';
export const DB_VERSION = 1;

export const STORES = {
  products: { keyPath: 'id' },
  bills: { keyPath: 'id' },
  settings: { keyPath: 'key' },
  snapshots: { keyPath: 'id' },   // safety copies taken before a restore
};

// Migrations run in order for every version between the old and new one.
// To change the schema later: bump DB_VERSION and add an entry here.
const MIGRATIONS = {
  1: (db) => {
    for (const [name, opts] of Object.entries(STORES)) {
      if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, opts);
    }
  },
};

let dbPromise = null;

export function openDatabase() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const idb = globalThis.indexedDB;
    if (!idb) return reject(new Error('indexedDB unavailable'));
    const req = idb.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = req.result;
      for (let v = (e.oldVersion || 0) + 1; v <= DB_VERSION; v++) MIGRATIONS[v](db, req.transaction);
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => { dbPromise = null; reject(req.error || new Error('open failed')); };
    req.onblocked = () => { dbPromise = null; reject(new Error('open blocked')); };
  });
  return dbPromise;
}

/** Close the connection (used by tests to simulate "browser closed and reopened"). */
export async function closeDatabase() {
  if (!dbPromise) return;
  const db = await dbPromise;
  db.close();
  dbPromise = null;
}

/**
 * Run `work(stores)` inside one transaction. `stores` maps name -> object store.
 * Resolves with work's return value after the transaction commits; rejects (and the
 * transaction rolls back) if anything throws or the transaction aborts.
 */
export async function runTx(storeNames, mode, work) {
  const db = await openDatabase();
  const names = Array.isArray(storeNames) ? storeNames : [storeNames];
  return new Promise((resolve, reject) => {
    let tx, result;
    try { tx = db.transaction(names, mode); } catch (e) { return reject(e); }
    const objs = {};
    for (const n of names) objs[n] = tx.objectStore(n);
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error || new Error('transaction aborted'));
    tx.onerror = () => { /* abort handler reports */ };
    try {
      result = work(objs, (v) => { result = v; });
    } catch (e) {
      try { tx.abort(); } catch { /* already finished */ }
      reject(e);
    }
  });
}

function reqPromise(req) {
  return new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
}

// ---- generic CRUD ----------------------------------------------------------

export async function getAll(store) {
  const db = await openDatabase();
  const tx = db.transaction(store, 'readonly');
  const p = reqPromise(tx.objectStore(store).getAll());
  return p;
}

export async function get(store, key) {
  const db = await openDatabase();
  const tx = db.transaction(store, 'readonly');
  const v = await reqPromise(tx.objectStore(store).get(key));
  return v === undefined ? null : v;
}

export function put(store, value) {
  return runTx(store, 'readwrite', (s) => { s[store].put(value); return value; });
}

export function putMany(store, values) {
  return runTx(store, 'readwrite', (s) => { values.forEach((v) => s[store].put(v)); return values.length; });
}

export function remove(store, key) {
  return runTx(store, 'readwrite', (s) => { s[store].delete(key); });
}

export function clear(store) {
  return runTx(store, 'readwrite', (s) => { s[store].clear(); });
}

// ---- settings --------------------------------------------------------------

export async function getSetting(key, fallback = null) {
  const row = await get('settings', key);
  return row ? row.value : fallback;
}

export function setSetting(key, value) {
  return put('settings', { key, value });
}

export function removeSetting(key) {
  return remove('settings', key);
}

// ---- whole-database operations (used by backup/restore) --------------------

/** Plain-object snapshot of user data. (Snapshots store itself is not exported.) */
export async function exportAll() {
  const [products, bills, settingRows] = await Promise.all([
    getAll('products'), getAll('bills'), getAll('settings'),
  ]);
  const settings = {};
  for (const r of settingRows) settings[r.key] = r.value;
  return { products, bills, settings };
}

/**
 * Atomically replace the given sections ('products' | 'bills' | 'settings').
 * Sections that are undefined are left untouched. One transaction: if any write fails
 * the whole thing is rolled back and the old data stays exactly as it was.
 */
export function replaceAll({ products, bills, settings }) {
  const names = [];
  if (products) names.push('products');
  if (bills) names.push('bills');
  if (settings) names.push('settings');
  if (!names.length) return Promise.resolve();
  return runTx(names, 'readwrite', (s) => {
    if (products) { s.products.clear(); products.forEach((p) => s.products.put(p)); }
    if (bills) { s.bills.clear(); bills.forEach((b) => s.bills.put(b)); }
    if (settings) {
      s.settings.clear();
      for (const [key, value] of Object.entries(settings)) s.settings.put({ key, value });
    }
  });
}
