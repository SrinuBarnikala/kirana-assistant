// backup.js — JSON backup / restore logic. No DOM (file download/picking is done by the UI).
//
// Restore safety:
//   1. the file is fully validated BEFORE anything is touched;
//   2. a snapshot of the current data is saved inside the database;
//   3. the new data is written in ONE transaction — if anything fails the transaction rolls back
//      and the existing data is untouched;
//   4. "undoRestore" puts the pre-restore snapshot back.

import * as storage from './storage.js';
import { validateProduct } from './products.js';
import { nowISO, dateStamp } from './utils.js';

export const BACKUP_APP = 'kirana-assistant';
export const BACKUP_VERSION = 1;
export const SNAPSHOT_ID = 'pre-restore';
// settings that belong to this device/session and are not carried in backups
const LOCAL_ONLY_SETTINGS = ['activeBill', 'lastBackupAt'];

/** scope: 'all' (products + bills + settings) or 'products' (products + settings, no bill history) */
export async function createBackup(scope = 'all') {
  const data = await storage.exportAll();
  const settings = { ...data.settings };
  LOCAL_ONLY_SETTINGS.forEach((k) => delete settings[k]);
  const out = { products: data.products, settings };
  if (scope === 'all') out.bills = data.bills;
  return { app: BACKUP_APP, schemaVersion: BACKUP_VERSION, exportedAt: nowISO(), scope, data: out };
}

export function backupFilename(scope = 'all', date = new Date()) {
  return `${scope === 'all' ? 'kirana-backup' : 'kirana-products'}-${dateStamp(date)}.json`;
}

export const serializeBackup = (backup) => JSON.stringify(backup, null, 1);

export async function markBackupDone() {
  await storage.setSetting('lastBackupAt', nowISO());
}

// ---- validation ------------------------------------------------------------

const fail = (code, message) => ({ ok: false, code, message });

/** Older schema versions would be upgraded here. */
function migrate(backup) {
  return backup; // only version 1 exists
}

export function parseBackup(text) {
  let obj;
  try { obj = JSON.parse(text); } catch { return fail('json', 'ఇది సరైన బ్యాకప్ ఫైల్ కాదు (ఫైల్ పాడైంది).'); }
  return validateBackup(obj);
}

export function validateBackup(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || obj.app !== BACKUP_APP) {
    return fail('format', 'ఇది ఈ యాప్ బ్యాకప్ ఫైల్ కాదు.');
  }
  const v = obj.schemaVersion;
  if (!Number.isInteger(v) || v < 1) return fail('version', 'బ్యాకప్ వెర్షన్ తెలియదు.');
  if (v > BACKUP_VERSION) return fail('version', 'ఈ బ్యాకప్ కొత్త వెర్షన్ యాప్‌ది. ముందు యాప్‌ను అప్‌డేట్ చేయండి.');
  const backup = migrate(obj);
  const d = backup.data;
  if (!d || typeof d !== 'object' || Array.isArray(d)) return fail('data', 'బ్యాకప్‌లో సమాచారం లేదు.');
  if (d.products === undefined && d.bills === undefined && d.settings === undefined) return fail('data', 'బ్యాకప్‌లో సమాచారం లేదు.');

  if (d.products !== undefined) {
    if (!Array.isArray(d.products)) return fail('products', 'వస్తువుల జాబితా సరిగా లేదు.');
    const ids = new Set();
    for (const p of d.products) {
      const errs = validateProduct(p);
      if (errs.length) return fail('products', `ఒక వస్తువు సరిగా లేదు (${p && p.name ? p.name : '?'}): ${errs[0]}`);
      if (ids.has(p.id)) return fail('products', 'ఒకే వస్తువు రెండుసార్లు ఉంది.');
      ids.add(p.id);
    }
  }
  if (d.bills !== undefined) {
    if (!Array.isArray(d.bills)) return fail('bills', 'బిల్లుల జాబితా సరిగా లేదు.');
    const ids = new Set();
    for (const b of d.bills) {
      const ok = b && typeof b === 'object' && typeof b.id === 'string' && b.id && Array.isArray(b.items) && Number.isInteger(b.total) && !ids.has(b.id);
      if (!ok) return fail('bills', 'ఒక బిల్లు సరిగా లేదు.');
      ids.add(b.id);
    }
  }
  if (d.settings !== undefined && (typeof d.settings !== 'object' || d.settings === null || Array.isArray(d.settings))) {
    return fail('settings', 'సెట్టింగ్స్ సరిగా లేవు.');
  }
  return { ok: true, backup };
}

/** Counts for the confirmation screen. */
export function summarizeBackup(backup) {
  const d = backup.data;
  return {
    exportedAt: backup.exportedAt,
    scope: backup.scope,
    products: d.products ? d.products.length : null,
    bills: d.bills ? d.bills.length : null,
  };
}

// ---- restore planning -------------------------------------------------------

/**
 * Compute what the database should contain after the restore.
 * mode 'replace': sections present in the file replace the current ones.
 * mode 'merge'  : keep everything; for products with the same id the newer `updatedAt` wins.
 * Returns an object with only the sections to write.
 */
export function planRestore(current, backup, mode) {
  const d = backup.data;
  const plan = {};
  if (mode === 'merge') {
    if (d.products) plan.products = mergeById(current.products, d.products, (a, b) => (b.updatedAt > a.updatedAt ? b : a));
    if (d.bills) plan.bills = mergeById(current.bills, d.bills, (a) => a);
    return plan;
  }
  if (d.products) plan.products = d.products;
  if (d.bills) plan.bills = d.bills;
  if (d.settings) {
    const keep = {};
    LOCAL_ONLY_SETTINGS.forEach((k) => { if (k in current.settings) keep[k] = current.settings[k]; });
    plan.settings = { ...d.settings, ...keep };
  }
  return plan;
}

function mergeById(existing, incoming, pick) {
  const map = new Map(existing.map((x) => [x.id, x]));
  for (const x of incoming) map.set(x.id, map.has(x.id) ? pick(map.get(x.id), x) : x);
  return [...map.values()];
}

/**
 * Restore a VALIDATED backup. Saves a safety snapshot first, writes atomically.
 * Returns { ok:true } or { ok:false, message } — on failure existing data is unchanged.
 */
export async function restoreBackup(backup, mode = 'replace') {
  try {
    const current = await storage.exportAll();
    await storage.put('snapshots', { id: SNAPSHOT_ID, createdAt: nowISO(), data: current });
    await storage.replaceAll(planRestore(current, backup, mode));
    return { ok: true };
  } catch (e) {
    return { ok: false, message: 'రీస్టోర్ కాలేదు. మీ పాత సమాచారం అలాగే ఉంది.', error: e };
  }
}

export async function getSnapshotInfo() {
  const s = await storage.get('snapshots', SNAPSHOT_ID);
  return s ? { createdAt: s.createdAt, products: s.data.products.length, bills: s.data.bills.length } : null;
}

/** Put the data back as it was just before the last restore. */
export async function undoRestore() {
  const s = await storage.get('snapshots', SNAPSHOT_ID);
  if (!s) return { ok: false, message: 'తిరిగి పెట్టడానికి పాత సమాచారం లేదు.' };
  try {
    await storage.replaceAll(s.data);
    return { ok: true };
  } catch (e) {
    return { ok: false, message: 'తిరిగి పెట్టలేకపోయాను.', error: e };
  }
}
