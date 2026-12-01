// products.js — product data model, validation and CRUD. No DOM.

import * as storage from './storage.js';
import { uid, nowISO, normalizeText, phraseScore } from './utils.js';
import { PRICING_TYPES, UNITS, baseUnitFor, validBundleSize } from './pricing.js';

const BASE_QTY = { weight: 1000000, volume: 1000000, piece: 1000, fixed: 1000, variants: 1000 };

/**
 * Product shape (all prices in paise, quantities in base units — see pricing.js):
 * { id, name, nameTe, nameEn, aliases[], pricing, basePrice, costPrice?, baseQty, baseUnit,
 *   variants:[{id,name,qty,unit,price,costPrice?}], active, createdAt, updatedAt, lastUsedAt, useCount }
 * basePrice / price = SELLING price (bills, calculator). costPrice = what the shop pays (restock list only);
 * optional (null/absent = not entered), same unit as the selling price.
 * bundleSize / bundleName (optional, on piece/fixed products and on variants): the item is BOUGHT in bundles of
 * that many packets (surf ×12); costPrice is then the price of one bundle. Selling is still per packet.
 */

const validCost = (c) => c == null || (Number.isInteger(c) && c > 0);
const validBundle = (n) => n == null || validBundleSize(n);
const COUNTED = ['piece', 'fixed'];

/** Returns a list of problems (Telugu messages). Empty list = valid. Used for forms AND restore validation. */
export function validateProduct(p) {
  const errors = [];
  if (!p || typeof p !== 'object') return ['వస్తువు సమాచారం సరిగా లేదు'];
  if (typeof p.id !== 'string' || !p.id) errors.push('id లేదు');
  if (typeof p.name !== 'string' || !p.name.trim()) errors.push('వస్తువు పేరు రాయండి');
  if (!PRICING_TYPES.includes(p.pricing)) errors.push('ధర రకం సరిగా లేదు');
  if (!Array.isArray(p.aliases) || p.aliases.some((a) => typeof a !== 'string')) errors.push('ఇతర పేర్లు సరిగా లేవు');
  if (!Array.isArray(p.variants)) errors.push('సైజుల జాబితా సరిగా లేదు');
  if (errors.length) return errors;

  if (p.pricing !== 'variants') {
    if (!Number.isInteger(p.basePrice) || p.basePrice <= 0) errors.push('ధర రాయండి');
    if (!Number.isInteger(p.baseQty) || p.baseQty <= 0) errors.push('కొలత సరిగా లేదు');
    if (!validCost(p.costPrice)) errors.push('కొన్న ధర సరిగా లేదు');
    if (!validBundle(p.bundleSize)) errors.push('బండిల్ సంఖ్య సరిగా లేదు');
  } else if (p.variants.length === 0) {
    errors.push('కనీసం ఒక సైజు/ప్యాకెట్ జోడించండి');
  }
  const seen = new Set();
  for (const v of p.variants) {
    if (!v || typeof v.id !== 'string' || !v.id || seen.has(v.id)) { errors.push('సైజు సరిగా లేదు'); continue; }
    seen.add(v.id);
    if (!Number.isInteger(v.price) || v.price <= 0) errors.push('ప్రతి సైజుకు ధర రాయండి');
    if (!validCost(v.costPrice)) errors.push('సైజు కొన్న ధర సరిగా లేదు');
    if (!validBundle(v.bundleSize)) errors.push('సైజు బండిల్ సంఖ్య సరిగా లేదు');
    if (v.unit != null && v.unit !== '' && !UNITS[v.unit]) errors.push('సైజు యూనిట్ సరిగా లేదు');
    if (v.qty != null && v.qty !== 0 && (!Number.isInteger(v.qty) || v.qty < 0)) errors.push('సైజు పరిమాణం సరిగా లేదు');
  }
  if (typeof p.active !== 'boolean') errors.push('active సరిగా లేదు');
  return errors;
}

/**
 * Turn form input into a complete product. `existing` keeps id/createdAt/usage stats.
 * input: { nameTe, nameEn, aliases (array or comma string), pricing, price (paise), costPrice (paise, optional), bundleSize, bundleName, variants[], active }
 * returns { ok, product } or { ok:false, errors }
 */
export function buildProduct(input, existing = null) {
  const nameTe = (input.nameTe || '').trim();
  const nameEn = (input.nameEn || '').trim();
  const aliases = (Array.isArray(input.aliases) ? input.aliases : String(input.aliases || '').split(/[,،\n;]/))
    .map((a) => a.trim()).filter(Boolean);
  const pricing = input.pricing;
  const now = nowISO();
  const product = {
    id: existing ? existing.id : uid(),
    name: nameTe || nameEn,
    nameTe, nameEn,
    aliases: [...new Set(aliases)],
    pricing,
    basePrice: pricing === 'variants' ? 0 : input.price,
    costPrice: pricing === 'variants' ? null : (input.costPrice || null),
    bundleSize: COUNTED.includes(pricing) ? (input.bundleSize || null) : null,     // only counted items come in bundles
    bundleName: COUNTED.includes(pricing) ? String(input.bundleName || '').trim() : '',
    baseQty: BASE_QTY[pricing] || 1000,
    baseUnit: baseUnitFor(pricing),
    variants: (input.variants || []).map((v) => ({
      id: v.id || uid(),
      name: (v.name || '').trim(),
      qty: v.qty || 0,
      unit: v.qty && v.unit ? v.unit : '',
      price: v.price,
      costPrice: v.costPrice || null,
      bundleSize: v.bundleSize || null,
      bundleName: v.bundleSize ? String(v.bundleName || '').trim() : '',
    })),
    active: input.active !== false,
    createdAt: existing ? existing.createdAt : now,
    updatedAt: now,
    lastUsedAt: existing ? existing.lastUsedAt || null : null,
    useCount: existing ? existing.useCount || 0 : 0,
  };
  // quantity and unit must agree for each variant
  for (const v of product.variants) {
    if (v.unit && !UNITS[v.unit]) v.unit = '';
  }
  const errors = validateProduct(product);
  if (errors.length) return { ok: false, errors };
  return { ok: true, product };
}

// ---- CRUD (persisted) ------------------------------------------------------

let cache = null;
const listeners = new Set();

export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function notify() { listeners.forEach((fn) => fn(cache)); }

export async function loadProducts() {
  cache = (await storage.getAll('products')).sort(byName);
  notify();
  return cache;
}

export function getProducts() { return cache || []; }
export function getProduct(id) { return getProducts().find((p) => p.id === id) || null; }
const byName = (a, b) => a.name.localeCompare(b.name, 'te');

export async function createProduct(input) {
  const r = buildProduct(input);
  if (!r.ok) return r;
  await storage.put('products', r.product);
  await loadProducts();
  return r;
}

export async function updateProduct(id, input) {
  const existing = getProduct(id) || (await storage.get('products', id));
  if (!existing) return { ok: false, errors: ['వస్తువు దొరకలేదు'] };
  const r = buildProduct(input, existing);
  if (!r.ok) return r;
  await storage.put('products', r.product);
  await loadProducts();
  return r;
}

/**
 * Set the registered cost price of a product (or of one of its sizes) - used when the wholesaler's
 * price has really changed. Selling prices are never touched. Returns { ok } or { ok:false, errors }.
 */
export async function setCostPrice(id, variantId, paise) {
  const existing = getProduct(id) || (await storage.get('products', id));
  if (!existing) return { ok: false, errors: ['వస్తువు దొరకలేదు'] };
  if (!Number.isInteger(paise) || paise <= 0) return { ok: false, errors: ['కొన్న ధర సరిగా లేదు'] };
  const next = { ...existing, updatedAt: nowISO() };
  if (variantId) {
    if (!existing.variants.some((v) => v.id === variantId)) return { ok: false, errors: ['సైజు దొరకలేదు'] };
    next.variants = existing.variants.map((v) => (v.id === variantId ? { ...v, costPrice: paise } : v));
  } else {
    if (existing.pricing === 'variants') return { ok: false, errors: ['సైజు ఎంచుకోండి'] };
    next.costPrice = paise;
  }
  const errors = validateProduct(next);
  if (errors.length) return { ok: false, errors };
  await storage.put('products', next);
  await loadProducts();
  return { ok: true, product: next };
}

export async function deleteProduct(id) {
  await storage.remove('products', id);
  await loadProducts();
}

/** Remember that a product was used (for the "recent" list). Never throws. */
export async function touchProduct(id) {
  try {
    const p = getProduct(id);
    if (!p) return;
    const updated = { ...p, lastUsedAt: nowISO(), useCount: (p.useCount || 0) + 1 };
    await storage.put('products', updated);
    cache = cache.map((x) => (x.id === id ? updated : x));
    notify();
  } catch { /* usage stats are optional */ }
}

// ---- search ---------------------------------------------------------------

export function allNames(p) {
  return [p.nameTe, p.nameEn, p.name, ...(p.aliases || [])].filter(Boolean);
}

/** Search active (or all) products by typed text; empty query returns everything. */
export function searchProducts(products, query, { activeOnly = false } = {}) {
  const list = activeOnly ? products.filter((p) => p.active) : products;
  const q = normalizeText(query);
  if (!q) return list;
  const scored = [];
  for (const p of list) {
    const names = allNames(p).map(normalizeText);
    let score = 0;
    if (names.some((n) => n.includes(q))) score = 1;
    else score = Math.max(...allNames(p).map((n) => phraseScore(q, n)));
    if (score >= 0.6) scored.push([score, p]);
  }
  return scored.sort((a, b) => b[0] - a[0]).map((x) => x[1]);
}

export function recentProducts(products, n = 6) {
  return products
    .filter((p) => p.active && p.lastUsedAt)
    .sort((a, b) => (b.lastUsedAt > a.lastUsedAt ? 1 : -1))
    .slice(0, n);
}
