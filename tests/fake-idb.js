// Minimal in-memory IndexedDB double (only the subset storage.js uses).
// Supports: open/upgrade, object stores with keyPath, put/get/getAll/delete/clear,
// transaction commit (oncomplete) and ROLLBACK on abort/error — enough to test persistence
// and atomic restore. Real-browser behaviour is checked separately in tests/browser-check.md.

export function createFakeIDB() {
  const dbs = new Map();
  const api = {
    failOn: null,                       // (storeName, op, value) => true to make that request fail
    open(name, version) {
      const req = { result: null, error: null };
      setTimeout(() => {
        let rec = dbs.get(name);
        const oldVersion = rec ? rec.version : 0;
        if (!rec) { rec = { version: 0, stores: new Map() }; dbs.set(name, rec); }
        const db = makeDB(rec, api);
        req.result = db;
        if (version > oldVersion) {
          rec.version = version;
          req.transaction = {};
          req.onupgradeneeded && req.onupgradeneeded({ oldVersion });
        }
        req.onsuccess && req.onsuccess();
      }, 0);
      return req;
    },
  };
  return api;
}

function makeDB(rec, api) {
  return {
    objectStoreNames: { contains: (n) => rec.stores.has(n) },
    createObjectStore(n, { keyPath }) { rec.stores.set(n, { keyPath, data: new Map() }); },
    close() {},
    transaction(names, mode) {
      names = [].concat(names);
      for (const n of names) if (!rec.stores.has(n)) throw new Error('NotFoundError: ' + n);
      const backup = mode === 'readwrite'
        ? new Map(names.map((n) => [n, new Map([...rec.stores.get(n).data].map(([k, v]) => [k, structuredClone(v)]))]))
        : null;
      const tx = {
        error: null, oncomplete: null, onabort: null, onerror: null,
        _pending: 0, _done: false,
        objectStore: (n) => makeStore(tx, rec.stores.get(n), n, api, mode),
        abort() {
          if (tx._done) throw new Error('InvalidStateError');
          rollback(tx, backup, rec);
        },
        _backup: backup, _rec: rec,
      };
      return tx;
    },
  };
}

function rollback(tx, backup, rec) {
  tx._done = true;
  if (backup) for (const [n, data] of backup) rec.stores.get(n).data = data;
  setTimeout(() => tx.onabort && tx.onabort(), 0);
}

function makeStore(tx, store, name, api, mode) {
  const run = (op, value, exec, write) => {
    const req = { result: undefined, error: null };
    tx._pending++;
    queueMicrotask(() => {
      if (tx._done) return;
      try {
        if (write && mode !== 'readwrite') throw new Error('ReadOnlyError');
        if (api.failOn && api.failOn(name, op, value)) throw new Error('ConstraintError (injected)');
        req.result = exec();
        req.onsuccess && req.onsuccess();
      } catch (e) {
        req.error = e; tx.error = e;
        req.onerror && req.onerror();
        tx.onerror && tx.onerror();
        if (!tx._done) rollback(tx, tx._backup, tx._rec);
        return;
      }
      tx._pending--;
      setTimeout(() => {
        if (!tx._done && tx._pending === 0) { tx._done = true; tx.oncomplete && tx.oncomplete(); }
      }, 0);
    });
    return req;
  };
  return {
    put: (v) => { const c = structuredClone(v); return run('put', v, () => { store.data.set(c[store.keyPath], c); return c[store.keyPath]; }, true); },
    get: (k) => run('get', k, () => (store.data.has(k) ? structuredClone(store.data.get(k)) : undefined)),
    getAll: () => run('getAll', null, () => [...store.data.values()].map((v) => structuredClone(v))),
    delete: (k) => run('delete', k, () => { store.data.delete(k); }, true),
    clear: () => run('clear', null, () => { store.data.clear(); }, true),
  };
}
