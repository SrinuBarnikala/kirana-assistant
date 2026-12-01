// restock.js — the "items to buy" list: things that are about to run out and must be paid for.
// State + rules only (no DOM). Prices are NOT stored here: every row keeps just which product,
// which size and how much, and is priced from the registered product each time
// (cost price = what the shopkeeper pays, selling price = what the stock is worth).
// So fixing a cost price in "వస్తువులు" updates the list immediately.

import * as storage from './storage.js';
import { uid, nowISO } from './utils.js';
import { restockLine } from './pricing.js';

const KEY = 'restockList';

/** item: { id, productId, variantId|null, name (for a deleted product), qty (base units, counts are milli-pieces), unit, byBundle, addedAt }
 * byBundle only remembers how it was typed (3 bundles vs 36 packets) so editing shows the same way; qty is always packets. */
let items = [];
const listeners = new Set();

export const getItems = () => items;
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }

function commit(next) {
  items = next;
  listeners.forEach((fn) => fn(items));
  storage.setSetting(KEY, items).catch(() => { /* the list is best-effort persisted, like the bill draft */ });
}

const validItem = (i) => i && typeof i === 'object' && typeof i.id === 'string' && typeof i.productId === 'string'
  && (i.variantId == null || typeof i.variantId === 'string') && Number.isInteger(i.qty) && i.qty > 0;

/** Restore the saved list at start-up. A damaged list is ignored, never fatal. */
export async function loadRestock() {
  try {
    const saved = await storage.getSetting(KEY, null);
    if (Array.isArray(saved) && saved.every(validItem)) {
      items = saved.map((i) => ({ ...i, variantId: i.variantId || null }));
      listeners.forEach((fn) => fn(items));
    }
  } catch { /* start with an empty list */ }
  return items;
}

/**
 * Register an item. The same product+size twice is ONE row (quantities add up),
 * so "toor dal 5 kg" and later "toor dal 2 kg" becomes 7 kg instead of two confusing rows.
 * Returns { item, merged }.
 */
export function addItem({ productId, variantId = null, name = '', qty, unit, byBundle = false }) {
  const same = items.find((i) => i.productId === productId && (i.variantId || null) === (variantId || null));
  if (same) {
    const merged = { ...same, qty: same.qty + qty, byBundle };
    commit(items.map((i) => (i.id === same.id ? merged : i)));
    return { item: merged, merged: true };
  }
  const item = { id: uid(), productId, variantId: variantId || null, name, qty, unit, byBundle, addedAt: nowISO() };
  commit([...items, item]);
  return { item, merged: false };
}

/** Change an existing row (edit screen). If it now equals another row, the two are combined. */
export function updateItem(id, { productId, variantId = null, name = '', qty, unit, byBundle = false }) {
  const current = items.find((i) => i.id === id);
  if (!current) return null;
  const twin = items.find((i) => i.id !== id && i.productId === productId && (i.variantId || null) === (variantId || null));
  if (twin) {
    commit(items.filter((i) => i.id !== id).map((i) => (i.id === twin.id ? { ...i, qty: i.qty + qty, byBundle } : i)));
    return twin;
  }
  const next = { ...current, productId, variantId: variantId || null, name, qty, unit, byBundle };
  commit(items.map((i) => (i.id === id ? next : i)));
  return next;
}

export function removeItem(id) {
  const index = items.findIndex((i) => i.id === id);
  if (index < 0) return null;
  const item = items[index];
  commit(items.filter((i) => i.id !== id));
  return { item, index };
}

export function restoreItem({ item, index }) {
  const next = [...items];
  next.splice(Math.min(index, next.length), 0, item);
  commit(next);
}

export function clearAll() { commit([]); }

/**
 * Price every row from the registered products.
 * Returns [{ item, product, line }] — `product`/`line` are null when the product was deleted or
 * the saved size no longer exists (the row is still shown so nothing silently disappears).
 */
export function resolveRows(list, getProduct) {
  return list.map((item) => {
    const product = getProduct(item.productId);
    if (!product) return { item, product: null, line: null };
    const r = restockLine(product, { variantId: item.variantId, qty: item.qty, unit: item.unit });
    return { item, product, line: r.ok ? r.line : null };
  });
}
