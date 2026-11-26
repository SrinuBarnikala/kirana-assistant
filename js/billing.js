// billing.js — the active customer bill (state + rules). No DOM.
// Prices ALWAYS come from pricing.buildLine() using registered products.

import * as storage from './storage.js';
import { uid, nowISO } from './utils.js';
import { billTotal, settle } from './pricing.js';

export function newBill() {
  return { id: uid(), createdAt: nowISO(), items: [], received: null };
}

let bill = newBill();
const listeners = new Set();

export const getBill = () => bill;
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }

function commit(next) {
  bill = next;
  listeners.forEach((fn) => fn(bill));
  storage.setSetting('activeBill', bill).catch(() => { /* draft persistence is best-effort */ });
}

const validLine = (i) => i && typeof i === 'object' && typeof i.id === 'string' && typeof i.productName === 'string'
  && Number.isInteger(i.qty) && i.qty > 0 && Number.isInteger(i.total) && i.total >= 0
  && Number.isInteger(i.unitPrice) && ['weight', 'volume', 'piece'].includes(i.kind);

/** Restore the unfinished bill after the app was closed. A damaged draft is ignored, never fatal. */
export async function loadActiveBill() {
  try {
    const saved = await storage.getSetting('activeBill', null);
    if (saved && Array.isArray(saved.items) && saved.items.every(validLine)
        && (saved.received == null || Number.isInteger(saved.received))) {
      bill = { id: saved.id || uid(), createdAt: saved.createdAt || nowISO(), items: saved.items, received: saved.received ?? null };
      listeners.forEach((fn) => fn(bill));
    }
  } catch { /* start with an empty bill */ }
  return bill;
}

/** Totals for display. */
export function summary(b = bill) {
  const lines = b.items;
  const total = billTotal(lines);
  const pay = settle(total, b.received);
  return {
    total, lineCount: lines.length,
    received: b.received, ...pay,
    hasReceived: b.received != null,
  };
}

export function addLine(line, source = 'manual') {
  const item = { ...line, id: uid(), source };
  commit({ ...bill, items: [...bill.items, item] });
  return item;
}

export function replaceItem(id, line) {
  commit({ ...bill, items: bill.items.map((i) => (i.id === id ? { ...line, id, source: i.source } : i)) });
}

export function removeItem(id) {
  const index = bill.items.findIndex((i) => i.id === id);
  if (index < 0) return null;
  const item = bill.items[index];
  commit({ ...bill, items: bill.items.filter((i) => i.id !== id) });
  return { item, index };
}

export function restoreItem({ item, index }) {
  const items = [...bill.items];
  items.splice(Math.min(index, items.length), 0, item);
  commit({ ...bill, items });
}

export function setReceived(paise) {
  commit({ ...bill, received: paise });
}

export function clearBill() {
  commit(newBill());
}

/** Finish the bill: store it in history (if enabled) and start a new one. */
export async function finishBill({ saveHistory = true } = {}) {
  const s = summary();
  if (s.lineCount === 0) return { ok: false, reason: 'empty' };
  const record = {
    id: bill.id, createdAt: bill.createdAt, finishedAt: nowISO(),
    items: bill.items.map(({ id, source, ...rest }) => rest),
    total: s.total, received: bill.received, change: s.change, due: s.due,
  };
  if (saveHistory) await storage.put('bills', record);
  commit(newBill());
  return { ok: true, record };
}

export async function listBills(limit = 50) {
  const all = await storage.getAll('bills');
  return all.sort((a, b) => (a.finishedAt < b.finishedAt ? 1 : -1)).slice(0, limit);
}

export function deleteBill(id) { return storage.remove('bills', id); }
