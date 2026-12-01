import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeIDB } from './fake-idb.js';
import * as storage from '../js/storage.js';
import * as products from '../js/products.js';
import * as restock from '../js/restock.js';
import * as backup from '../js/backup.js';
import { restockLine, restockTotals, buildLine, costPriceOf, amountToBase, billTotal } from '../js/pricing.js';

const kg = (n) => amountToBase(String(n), 'kg');
const pcs = (n) => n * 1000;

// selling price + cost price, in paise
function shop() {
  const mk = (input) => { const r = products.buildProduct(input); assert.ok(r.ok, r.errors && r.errors.join()); return r.product; };
  return {
    urad: mk({ nameTe: 'మినప్పప్పు', pricing: 'weight', price: 14500, costPrice: 13500 }),
    toor: mk({ nameTe: 'కందిపప్పు', pricing: 'weight', price: 16000, costPrice: 15000 }),
    soap: mk({ nameTe: 'సంతూర్ సోప్', pricing: 'piece', price: 4000, costPrice: 3600 }),
    egg: mk({ nameTe: 'గుడ్డు', pricing: 'piece', price: 700, costPrice: 600 }),
    coco: mk({ nameTe: 'కొబ్బరికాయ', pricing: 'piece', price: 2500, costPrice: 2000 }),
    nocost: mk({ nameTe: 'ఉప్పు', pricing: 'weight', price: 2000 }),
    oil: mk({
      nameTe: 'నూనె', pricing: 'volume', price: 15000, costPrice: 14000,
      variants: [{ name: '1 లీటరు', qty: 1000000, unit: 'l', price: 15000, costPrice: 14200 }, { name: '½ లీటరు', qty: 500000, unit: 'l', price: 7800 }],
    }),
  };
}

test('a registered shopping list: pay (cost), worth (selling) and profit', () => {
  const p = shop();
  const lines = [
    restockLine(p.urad, { qty: kg(5) }),      // 5 kg × ₹135 = 675 ; worth 725
    restockLine(p.toor, { qty: kg(5) }),      // 750 ; 800
    restockLine(p.soap, { qty: pcs(12) }),    // 432 ; 480
    restockLine(p.egg, { qty: pcs(30) }),     // 180 ; 210
    restockLine(p.coco, { qty: pcs(10) }),    // 200 ; 250
  ].map((r) => { assert.ok(r.ok); return r.line; });

  assert.deepEqual(lines.map((l) => l.costTotal), [67500, 75000, 43200, 18000, 20000]);
  assert.deepEqual(lines.map((l) => l.total), [72500, 80000, 48000, 21000, 25000]);
  const t = restockTotals(lines);
  assert.equal(t.pay, 223700);
  assert.equal(t.worth, 246500);
  assert.equal(t.profit, 22800);
  assert.equal(t.worth - t.pay, t.profit);
  assert.equal(t.missing, 0);
});

test('cost price never leaks into customer billing: buildLine / bill totals use the selling price only', () => {
  const p = shop();
  const bill = buildLine(p.urad, { qty: kg(5) });
  assert.equal(bill.line.total, 72500);
  assert.equal(bill.line.unitPrice, 14500);
  assert.ok(!('costTotal' in bill.line) && !('costUnitPrice' in bill.line));
  assert.equal(billTotal([bill.line]), 72500);
  // changing the cost price changes nothing in the bill
  const cheaper = { ...p.urad, costPrice: 1 };
  assert.equal(buildLine(cheaper, { qty: kg(5) }).line.total, 72500);
});

test('items without a cost price are left out of the sums and counted as missing', () => {
  const p = shop();
  const a = restockLine(p.urad, { qty: kg(5) }).line;
  const b = restockLine(p.nocost, { qty: kg(2) }).line;
  assert.equal(b.costTotal, null);
  assert.equal(b.profit, null);
  assert.equal(b.total, 4000);                       // still priced at the selling price
  const t = restockTotals([a, b]);
  assert.deepEqual([t.pay, t.worth, t.profit, t.missing, t.counted], [67500, 72500, 5000, 1, 1]);
});

test('variants: each size uses its own cost price; a size without one is "missing"', () => {
  const p = shop();
  const [one, half] = p.oil.variants;
  const a = restockLine(p.oil, { variantId: one.id, qty: pcs(6) });
  assert.equal(a.line.costTotal, 6 * 14200);
  assert.equal(a.line.total, 6 * 15000);
  const b = restockLine(p.oil, { variantId: half.id, qty: pcs(4) });
  assert.equal(b.line.costTotal, null);
  // by-the-litre rate of a product that also has sizes uses the product-level cost
  const rate = restockLine(p.oil, { qty: amountToBase('2', 'l'), unit: 'l' });
  assert.equal(rate.line.costTotal, 28000);
  assert.equal(costPriceOf(p.oil, one.id), 14200);
  assert.equal(costPriceOf(p.oil, half.id), null);
});

test('rounding is per line, in whole paise', () => {
  const p = shop();
  const r = restockLine(p.urad, { qty: amountToBase('250', 'g') });       // 0.25 kg
  assert.equal(r.line.costTotal, 3375);                                  // 33.75
  assert.equal(r.line.total, 3625);
  assert.equal(r.line.profit, 250);
});

test('a loss (cost above selling price) shows as a negative profit', () => {
  const r = products.buildProduct({ nameTe: 'x', pricing: 'piece', price: 1000, costPrice: 1200 });
  assert.ok(r.ok);
  assert.equal(restockLine(r.product, { qty: pcs(10) }).line.profit, -2000);
});

test('invalid quantities are rejected like in billing', () => {
  const p = shop();
  assert.equal(restockLine(p.urad, { qty: 0 }).ok, false);
  const packet = products.buildProduct({ nameTe: 'p', pricing: 'fixed', price: 500, costPrice: 450 }).product;
  assert.equal(restockLine(packet, { qty: 1500 }).error, 'integer');       // 1.5 packets
});

// ---- product data: cost price is optional and validated ------------------------------------------

test('cost price is optional: old products without it stay valid', () => {
  const old = products.buildProduct({ nameTe: 'బియ్యం', pricing: 'weight', price: 8000 }).product;
  assert.equal(old.costPrice, null);
  const legacy = { ...old }; delete legacy.costPrice;
  assert.deepEqual(products.validateProduct(legacy), []);
});

test('a bad cost price is rejected', () => {
  for (const bad of [0, -5, 1.5, '135']) {
    const p = { ...shop().urad, costPrice: bad };
    assert.ok(products.validateProduct(p).length > 0, `cost ${bad} should be invalid`);
  }
  const v = shop().oil; v.variants[0].costPrice = -1;
  assert.ok(products.validateProduct(v).length > 0);
});

test('variant-only products keep no product-level cost price', () => {
  const r = products.buildProduct({ nameTe: 'నెయ్యి', pricing: 'variants', costPrice: 999, variants: [{ name: 'a', price: 500, costPrice: 450 }] });
  assert.equal(r.product.costPrice, null);
  assert.equal(r.product.variants[0].costPrice, 450);
});

// ---- list state + persistence -----------------------------------------------------------------------

beforeEach(async () => {
  await storage.closeDatabase();
  globalThis.indexedDB = createFakeIDB();
  restock.clearAll();
});

test('the list survives closing and reopening the app, and a repeated item adds up', async () => {
  const p = shop();
  restock.addItem({ productId: p.urad.id, name: 'urad', qty: kg(5), unit: 'kg' });
  restock.addItem({ productId: p.toor.id, name: 'toor', qty: kg(5), unit: 'kg' });
  const again = restock.addItem({ productId: p.urad.id, name: 'urad', qty: kg(2), unit: 'kg' });
  assert.equal(again.merged, true);
  assert.equal(restock.getItems().length, 2);
  assert.equal(restock.getItems()[0].qty, kg(7));

  await new Promise((r) => setTimeout(r, 20));
  const saved = await storage.getSetting('restockList', null);          // what the app wrote to disk
  assert.deepEqual(saved.map((i) => i.qty), [kg(7), kg(5)]);
  await storage.closeDatabase();                                          // "close the app" ...
  const loaded = await restock.loadRestock();                             // ... and reopen: the list is read back
  assert.deepEqual(loaded.map((i) => i.qty), [kg(7), kg(5)]);
});

test('a damaged saved list is ignored, not fatal', async () => {
  await storage.setSetting('restockList', [{ id: 'x', productId: 5, qty: 'lots' }]);
  const loaded = await restock.loadRestock();
  assert.deepEqual(loaded, []);
});

test('remove + undo puts the row back where it was; editing into an existing row combines them', () => {
  const p = shop();
  const a = restock.addItem({ productId: p.urad.id, qty: kg(5), unit: 'kg' }).item;
  restock.addItem({ productId: p.toor.id, qty: kg(5), unit: 'kg' });
  const removed = restock.removeItem(a.id);
  assert.equal(restock.getItems().length, 1);
  restock.restoreItem(removed);
  assert.equal(restock.getItems()[0].productId, p.urad.id);

  const toorRow = restock.getItems()[1];
  restock.updateItem(toorRow.id, { productId: p.urad.id, qty: kg(1), unit: 'kg' });   // toor row turned into urad
  assert.equal(restock.getItems().length, 1);
  assert.equal(restock.getItems()[0].qty, kg(6));
});

test('rows are priced live from the product: fixing a cost price updates the list; a deleted product stays visible', () => {
  const p = shop();
  restock.addItem({ productId: p.nocost.id, name: 'salt', qty: kg(2), unit: 'kg' });
  restock.addItem({ productId: 'gone', name: 'old item', qty: kg(1), unit: 'kg' });
  const lookup = (map) => (id) => map[id] || null;

  let rows = restock.resolveRows(restock.getItems(), lookup({ [p.nocost.id]: p.nocost }));
  assert.equal(rows[0].line.costTotal, null);
  assert.equal(rows[1].product, null);
  assert.equal(rows[1].line, null);
  assert.equal(rows[1].item.name, 'old item');

  const fixed = { ...p.nocost, costPrice: 1800 };
  rows = restock.resolveRows(restock.getItems(), lookup({ [fixed.id]: fixed }));
  assert.equal(rows[0].line.costTotal, 3600);
  assert.equal(rows[0].line.profit, 400);
});

test('a size that was deleted from the product does not crash the list', () => {
  const p = shop();
  restock.addItem({ productId: p.oil.id, variantId: 'deleted-size', qty: pcs(2), unit: 'pc' });
  const rows = restock.resolveRows(restock.getItems(), (id) => (id === p.oil.id ? p.oil : null));
  assert.equal(rows[0].product.id, p.oil.id);
  assert.equal(rows[0].line, null);
});

// ---- backup compatibility ----------------------------------------------------------------------------

test('cost prices and the restock list travel in a backup and restore', async () => {
  const p = shop();
  await storage.put('products', p.urad);
  await restock.loadRestock();
  restock.addItem({ productId: p.urad.id, name: 'urad', qty: kg(5), unit: 'kg' });
  await new Promise((r) => setTimeout(r, 20));

  const b = await backup.createBackup('all');
  const parsed = backup.parseBackup(backup.serializeBackup(b));
  assert.ok(parsed.ok, parsed.message);
  assert.equal(parsed.backup.data.products[0].costPrice, 13500);
  assert.equal(parsed.backup.data.settings.restockList.length, 1);
});

test('an old backup without cost prices still restores', () => {
  const old = shop().urad; delete old.costPrice;
  const file = { app: backup.BACKUP_APP, schemaVersion: 1, exportedAt: 'x', scope: 'products', data: { products: [old] } };
  assert.ok(backup.validateBackup(file).ok);
});

// ---- bundles: bought by the bundle (surf ×12, milk box ×22), sold by the packet --------------------------

import { restockDetail, bundleOf } from '../js/pricing.js';

function bundled() {
  const mk = (input) => { const r = products.buildProduct(input); assert.ok(r.ok, r.errors && r.errors.join()); return r.product; };
  return {
    // sells at ₹10 a packet; a bundle of 12 costs ₹100 -> ₹8.333… per packet (not a whole number of paise)
    surf: mk({ nameTe: 'సర్ఫ్', pricing: 'fixed', price: 1000, costPrice: 10000, bundleSize: 12, bundleName: 'బండిల్' }),
    milk: mk({ nameTe: 'పాలు ½ లీ', pricing: 'piece', price: 2500, costPrice: 51000, bundleSize: 22, bundleName: 'బాక్స్' }),
    lays: mk({ nameTe: 'లేస్', pricing: 'fixed', price: 2000, costPrice: 20000, bundleSize: 12 }),
    rice: mk({ nameTe: 'బియ్యం', pricing: 'weight', price: 8000, costPrice: 6000, bundleSize: 12 }),       // weight items are never bundled
  };
}

test('bundles: whole bundles are exact, no paisa lost (₹100 per 12 packets)', () => {
  const b = bundled();
  const r = restockLine(b.surf, { qty: 36000 });                      // 3 bundles = 36 packets
  assert.equal(r.line.costTotal, 30000);                              // exactly 3 × ₹100
  assert.equal(r.line.total, 36 * 1000);                              // worth = 36 packets × ₹10
  assert.equal(r.line.profit, 36000 - 30000);
  assert.equal(r.line.costBundleSize, 12);
  const milk = restockLine(b.milk, { qty: 66000 });                   // 3 boxes of 22
  assert.equal(milk.line.costTotal, 3 * 51000);
  assert.equal(milk.line.total, 66 * 2500);
});

test('bundles: loose packets are priced in proportion, rounded once per line', () => {
  const b = bundled();
  const r = restockLine(b.surf, { qty: 5000 });                       // 5 packets of a ₹100/12 bundle = ₹41.666…
  assert.equal(r.line.costTotal, 4167);
  const r2 = restockLine(b.surf, { qty: 29000 });                     // 2 bundles + 5 loose
  assert.equal(r2.line.costTotal, 24167);                            // 29 packets × ₹100/12 = ₹241.67
});

test('bundles: shopping list text says how many bundles and packets', () => {
  const b = bundled();
  assert.equal(restockDetail(restockLine(b.surf, { qty: 36000 }).line), '3 బండిల్ × ₹100 = 36 ప్యాకెట్లు');
  assert.match(restockDetail(restockLine(b.surf, { qty: 29000 }).line), /^2 బండిల్ × ₹100 \+ 5 వేరుగా/);
  assert.match(restockDetail(restockLine(b.surf, { qty: 5000 }).line), /^5 ఒక్కోటి/);
  assert.match(restockDetail(restockLine(b.lays, { qty: 24000 }).line), /^2 బండిల్ × ₹200/);     // default name
  assert.match(restockDetail(restockLine(b.milk, { qty: 22000 }).line), /^1 బాక్స్ × ₹510/);
});

test('bundles: only whole packets, and only counted products can be bundled', () => {
  const b = bundled();
  assert.equal(restockLine(b.surf, { qty: 1500 }).ok, false);         // 1.5 packets
  assert.equal(b.rice.bundleSize, null);                              // weight product: the size is dropped
  assert.equal(bundleOf(b.rice), null);
  assert.equal(restockLine(b.rice, { qty: kg(2) }).line.costTotal, 12000);   // plain per-kg cost, unaffected
});

test('bundles never change customer billing', () => {
  const b = bundled();
  assert.equal(buildLine(b.surf, { qty: 3000 }).line.total, 3000);    // 3 packets × ₹10, not a bundle price
  assert.equal(buildLine(b.milk, { qty: 2000 }).line.total, 5000);
});

test('bundle size is validated; variants can have their own bundles', () => {
  for (const bad of [1, 0, -3, 2.5, 5000, '12']) {
    assert.ok(products.validateProduct({ ...bundled().surf, bundleSize: bad }).length > 0, `size ${bad}`);
  }
  assert.deepEqual(products.validateProduct({ ...bundled().surf, bundleSize: null }), []);
  const oil = products.buildProduct({
    nameTe: 'నూనె', pricing: 'variants',
    variants: [{ name: '1 లీ', price: 15000, costPrice: 160000, bundleSize: 12, bundleName: 'బాక్స్' }, { name: '½ లీ', price: 7800, costPrice: 7000 }],
  }).product;
  const [one, half] = oil.variants;
  assert.deepEqual(bundleOf(oil, one.id), { size: 12, name: 'బాక్స్' });
  assert.equal(bundleOf(oil, half.id), null);
  assert.equal(restockLine(oil, { variantId: one.id, qty: 24000 }).line.costTotal, 320000);   // 2 boxes
  assert.equal(restockLine(oil, { variantId: half.id, qty: 24000 }).line.costTotal, 24 * 7000);   // per packet
});

test('old products and backups without bundle fields still work', () => {
  const old = bundled().surf; delete old.bundleSize; delete old.bundleName;
  assert.deepEqual(products.validateProduct(old), []);
  assert.equal(restockLine(old, { qty: 3000 }).line.costTotal, 30000);   // treated as ₹100 per packet
});

test('a bundled row remembers how it was typed and combines with the same product', () => {
  const b = bundled();
  restock.addItem({ productId: b.surf.id, qty: 36000, unit: 'pc', byBundle: true });
  const again = restock.addItem({ productId: b.surf.id, qty: 5000, unit: 'pc', byBundle: false });
  assert.equal(again.merged, true);
  assert.equal(restock.getItems()[0].qty, 41000);
  const rows = restock.resolveRows(restock.getItems(), (id) => (id === b.surf.id ? b.surf : null));
  assert.equal(rows[0].line.costTotal, Math.round(10000 * 41 / 12));
});
