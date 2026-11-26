import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeIDB } from './fake-idb.js';
import * as storage from '../js/storage.js';
import * as products from '../js/products.js';
import * as backup from '../js/backup.js';
import { makeProducts } from './fixtures.js';

let idb;
beforeEach(async () => {
  await storage.closeDatabase();
  idb = createFakeIDB();
  globalThis.indexedDB = idb;
});

async function seed() {
  const P = makeProducts();
  await storage.putMany('products', Object.values(P));
  await storage.put('bills', { id: 'b1', createdAt: 'x', finishedAt: '2026-01-01T00:00:00Z', items: [{ productName: 'గుడ్డు' }], total: 2100, received: 2500, change: 400, due: 0 });
  await storage.setSetting('voiceLang', 'te-IN');
  await storage.setSetting('activeBill', { id: 'draft', items: [] });
  return P;
}

const sortById = (a) => [...a].sort((x, y) => (x.id > y.id ? 1 : -1));

test('export then import preserves all data (products, variants, bills, settings)', async () => {
  const P = await seed();
  const file = backup.serializeBackup(await backup.createBackup('all'));

  await storage.replaceAll({ products: [], bills: [], settings: {} });        // wipe = "new phone"
  assert.equal((await storage.getAll('products')).length, 0);

  const parsed = backup.parseBackup(file);
  assert.ok(parsed.ok);
  const r = await backup.restoreBackup(parsed.backup, 'replace');
  assert.ok(r.ok);

  assert.deepEqual(sortById(await storage.getAll('products')), sortById(Object.values(P)));
  assert.equal((await storage.getAll('bills')).length, 1);
  assert.equal(await storage.getSetting('voiceLang'), 'te-IN');
  const oil = (await storage.getAll('products')).find((p) => p.name === 'నూనె');
  assert.equal(oil.variants.length, 3);                                        // variants + prices kept
});

test('backup file carries schema version, timestamp and a dated filename', async () => {
  await seed();
  const b = await backup.createBackup('all');
  assert.equal(b.app, 'kirana-assistant');
  assert.equal(b.schemaVersion, 1);
  assert.ok(!Number.isNaN(Date.parse(b.exportedAt)));
  assert.match(backup.backupFilename('all', new Date(2026, 10, 22)), /^kirana-backup-2026-11-22\.json$/);
  assert.equal('activeBill' in b.data.settings, false);                         // draft bill not exported
});

test('products-only backup leaves bill history out, and restoring it keeps existing bills', async () => {
  await seed();
  const b = await backup.createBackup('products');
  assert.equal(b.data.bills, undefined);
  const parsed = backup.validateBackup(JSON.parse(JSON.stringify(b)));
  assert.ok(parsed.ok);
  await backup.restoreBackup(parsed.backup, 'replace');
  assert.equal((await storage.getAll('bills')).length, 1);
});

test('invalid JSON is rejected', () => {
  const r = backup.parseBackup('{ this is not json');
  assert.equal(r.ok, false);
  assert.equal(r.code, 'json');
  assert.match(r.message, /బ్యాకప్/);
});

test('wrong file format / missing data are rejected', () => {
  assert.equal(backup.parseBackup('[]').code, 'format');
  assert.equal(backup.parseBackup('{"app":"other","schemaVersion":1}').code, 'format');
  assert.equal(backup.parseBackup('{"app":"kirana-assistant","schemaVersion":1,"data":{}}').code, 'data');
});

test('unsupported versions are rejected (newer, zero, non-integer)', () => {
  const mk = (v) => JSON.stringify({ app: 'kirana-assistant', schemaVersion: v, data: { products: [] } });
  assert.equal(backup.parseBackup(mk(99)).code, 'version');
  assert.equal(backup.parseBackup(mk(0)).code, 'version');
  assert.equal(backup.parseBackup(mk('1')).code, 'version');
  assert.equal(backup.parseBackup(mk(1)).ok, true);
});

test('corrupted product inside a valid-looking backup is rejected', async () => {
  const P = makeProducts();
  const bad = { ...P.egg, basePrice: -5 };
  const file = JSON.stringify({ app: 'kirana-assistant', schemaVersion: 1, data: { products: [P.rice, bad] } });
  const r = backup.parseBackup(file);
  assert.equal(r.ok, false);
  assert.equal(r.code, 'products');
});

test('failed restoration does not destroy existing data', async () => {
  const P = await seed();
  const incoming = { app: 'kirana-assistant', schemaVersion: 1, exportedAt: 'x', scope: 'all',
    data: { products: [P.rice, { ...P.egg, id: 'will-fail' }], bills: [], settings: {} } };
  const parsed = backup.validateBackup(incoming);
  assert.ok(parsed.ok);

  idb.failOn = (store, op, v) => store === 'products' && op === 'put' && v.id === 'will-fail';
  const r = await backup.restoreBackup(parsed.backup, 'replace');
  idb.failOn = null;

  assert.equal(r.ok, false);
  assert.match(r.message, /పాత సమాచారం/);
  assert.equal((await storage.getAll('products')).length, Object.keys(P).length);   // nothing lost
  assert.equal((await storage.getAll('bills')).length, 1);
  assert.equal(await storage.getSetting('voiceLang'), 'te-IN');
});

test('restore keeps a snapshot; undoRestore brings the previous state back', async () => {
  const P = await seed();
  const incoming = backup.validateBackup({ app: 'kirana-assistant', schemaVersion: 1, data: { products: [P.rice], bills: [], settings: {} } }).backup;
  assert.ok((await backup.restoreBackup(incoming, 'replace')).ok);
  assert.equal((await storage.getAll('products')).length, 1);
  assert.equal((await backup.getSnapshotInfo()).products, Object.keys(P).length);

  assert.ok((await backup.undoRestore()).ok);
  assert.equal((await storage.getAll('products')).length, Object.keys(P).length);
  assert.equal((await storage.getAll('bills')).length, 1);
});

test('replace restore keeps this phone\'s unfinished bill and last-backup date', async () => {
  const P = await seed();
  await storage.setSetting('lastBackupAt', '2026-01-01');
  const incoming = backup.validateBackup({ app: 'kirana-assistant', schemaVersion: 1, data: { products: [P.rice], settings: { voiceLang: 'en-IN' } } }).backup;
  await backup.restoreBackup(incoming, 'replace');
  assert.equal(await storage.getSetting('voiceLang'), 'en-IN');
  assert.deepEqual(await storage.getSetting('activeBill'), { id: 'draft', items: [] });
  assert.equal(await storage.getSetting('lastBackupAt'), '2026-01-01');
});

test('merge restore: union of products, newer updatedAt wins', async () => {
  const P = await seed();
  const older = { ...P.rice, basePrice: 1, updatedAt: '2000-01-01T00:00:00.000Z' };
  const newer = { ...P.egg, basePrice: 999, updatedAt: '2999-01-01T00:00:00.000Z' };
  const extra = { ...P.cig, id: 'brand-new', name: 'కొత్తది' };
  const incoming = backup.validateBackup({ app: 'kirana-assistant', schemaVersion: 1, data: { products: [older, newer, extra] } }).backup;
  assert.ok((await backup.restoreBackup(incoming, 'merge')).ok);
  const all = await storage.getAll('products');
  assert.equal(all.length, Object.keys(P).length + 1);
  assert.equal(all.find((p) => p.id === P.rice.id).basePrice, 8000);     // kept current (newer)
  assert.equal(all.find((p) => p.id === P.egg.id).basePrice, 999);       // took incoming (newer)
});

test('products module still works after a restore (cache reload)', async () => {
  const P = await seed();
  const incoming = backup.validateBackup({ app: 'kirana-assistant', schemaVersion: 1, data: { products: [P.rice] } }).backup;
  await backup.restoreBackup(incoming, 'replace');
  assert.equal((await products.loadProducts()).length, 1);
});
