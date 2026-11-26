import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeIDB } from './fake-idb.js';
import * as storage from '../js/storage.js';
import * as products from '../js/products.js';
import { amountToBase } from '../js/pricing.js';

let idb;
beforeEach(async () => {
  await storage.closeDatabase();
  idb = createFakeIDB();
  globalThis.indexedDB = idb;
});

const eggInput = { nameTe: 'గుడ్డు', pricing: 'piece', price: 700, aliases: 'గుడ్లు, egg' };

test('register a product and read it back', async () => {
  const r = await products.createProduct(eggInput);
  assert.ok(r.ok);
  assert.equal(r.product.name, 'గుడ్డు');
  assert.deepEqual(r.product.aliases, ['గుడ్లు', 'egg']);
  assert.equal(products.getProducts().length, 1);
  assert.ok(r.product.createdAt && r.product.updatedAt && r.product.active === true);
});

test('persistence: data survives closing and reopening the database', async () => {
  await products.createProduct(eggInput);
  await products.createProduct({ nameTe: 'బియ్యం', pricing: 'weight', price: 8000 });
  await storage.setSetting('voiceLang', 'te-IN');
  await storage.closeDatabase();                       // "browser closed"
  const again = await products.loadProducts();         // "browser reopened"
  assert.equal(again.length, 2);
  assert.deepEqual(again.map((p) => p.name).sort(), ['గుడ్డు', 'బియ్యం'].sort());
  assert.equal(await storage.getSetting('voiceLang'), 'te-IN');
});

test('edit a product / update the price', async () => {
  const { product } = await products.createProduct(eggInput);
  const r = await products.updateProduct(product.id, { ...eggInput, price: 800 });
  assert.ok(r.ok);
  const saved = await storage.get('products', product.id);
  assert.equal(saved.basePrice, 800);
  assert.equal(saved.createdAt, product.createdAt);
  assert.ok(saved.updatedAt >= product.updatedAt);
});

test('delete a product', async () => {
  const { product } = await products.createProduct(eggInput);
  await products.deleteProduct(product.id);
  assert.equal((await storage.getAll('products')).length, 0);
  assert.equal(products.getProducts().length, 0);
});

test('validation: missing name, missing price, variants required', async () => {
  assert.equal((await products.createProduct({ pricing: 'piece', price: 700 })).ok, false);
  assert.equal((await products.createProduct({ nameTe: 'x', pricing: 'piece', price: 0 })).ok, false);
  assert.equal((await products.createProduct({ nameTe: 'x', pricing: 'variants', variants: [] })).ok, false);
  assert.equal((await products.createProduct({ nameTe: 'x', pricing: 'bogus', price: 5 })).ok, false);
  assert.equal((await storage.getAll('products')).length, 0);
});

test('multiple variants of one product are stored independently', async () => {
  const r = await products.createProduct({
    nameTe: 'నూనె', pricing: 'volume', price: 15000,
    variants: [
      { qty: amountToBase('1', 'l'), unit: 'l', price: 15000 },
      { qty: amountToBase('500', 'ml'), unit: 'ml', price: 7800 },
    ],
  });
  assert.ok(r.ok);
  const saved = await storage.get('products', r.product.id);
  assert.equal(saved.variants.length, 2);
  assert.notEqual(saved.variants[0].id, saved.variants[1].id);
  assert.deepEqual(saved.variants.map((v) => v.price), [15000, 7800]);
});

test('search finds products by Telugu name, alias and English name; recent list works', async () => {
  const a = (await products.createProduct(eggInput)).product;
  await products.createProduct({ nameTe: 'సంతూర్ సోప్', nameEn: 'Santoor soap', pricing: 'piece', price: 4000, aliases: 'సబ్బు' });
  const all = products.getProducts();
  assert.equal(products.searchProducts(all, 'గుడ్లు')[0].id, a.id);
  assert.equal(products.searchProducts(all, 'santoor')[0].name, 'సంతూర్ సోప్');
  assert.equal(products.searchProducts(all, 'సబ్బు')[0].name, 'సంతూర్ సోప్');
  assert.equal(products.searchProducts(all, '').length, 2);
  await products.touchProduct(a.id);
  assert.equal(products.recentProducts(products.getProducts())[0].id, a.id);
});

test('inactive products are hidden from active-only search', async () => {
  const { product } = await products.createProduct({ ...eggInput, active: false });
  assert.equal(products.searchProducts([product], '', { activeOnly: true }).length, 0);
});

test('transactions: a failed write rolls the whole transaction back', async () => {
  await storage.put('products', { id: 'a', name: 'A' });
  idb.failOn = (store, op, v) => op === 'put' && v.id === 'bad';
  await assert.rejects(storage.replaceAll({ products: [{ id: 'new1', name: 'N' }, { id: 'bad', name: 'B' }] }));
  idb.failOn = null;
  const left = await storage.getAll('products');
  assert.deepEqual(left.map((p) => p.id), ['a']);       // old data intact
});
