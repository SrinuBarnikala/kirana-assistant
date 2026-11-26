import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeIDB } from './fake-idb.js';
import * as storage from '../js/storage.js';
import * as billing from '../js/billing.js';
import { buildLine, moneyToQuantity, formatQty, lineDetail, lineForMoney } from '../js/pricing.js';
import { buildProduct } from '../js/products.js';
import { makeProducts } from './fixtures.js';

const P = makeProducts();

beforeEach(async () => {
  await storage.closeDatabase();
  globalThis.indexedDB = createFakeIDB();
  billing.clearBill();
});

test('manual bill: add items, total and change update (₹141, paid ₹150 → ₹9)', () => {
  billing.addLine(buildLine(P.egg, { qty: 3000 }).line);
  billing.addLine(buildLine(P.soap, { qty: 2000 }).line);
  billing.addLine(buildLine(P.rice, { qty: 500000, unit: 'g' }).line);
  billing.setReceived(15000);
  const s = billing.summary();
  assert.equal(s.total, 14100);
  assert.equal(s.change, 900);
  assert.equal(s.status, 'change');
  billing.setReceived(14100);
  assert.equal(billing.summary().status, 'exact');
  billing.setReceived(10000);
  const short = billing.summary();
  assert.equal(short.status, 'short');
  assert.equal(short.due, 4100);
  assert.equal(short.change, 0);
});

test('edit and delete items; undo delete restores position', () => {
  const a = billing.addLine(buildLine(P.egg, { qty: 3000 }).line);
  const b = billing.addLine(buildLine(P.soap, { qty: 1000 }).line);
  billing.replaceItem(a.id, buildLine(P.egg, { qty: 6000 }).line);
  assert.equal(billing.summary().total, 4200 + 4000);
  const removed = billing.removeItem(a.id);
  assert.equal(billing.getBill().items.length, 1);
  billing.restoreItem(removed);
  assert.deepEqual(billing.getBill().items.map((i) => i.id), [a.id, b.id]);
});

test('finish bill saves to history and starts a new bill; refuses an empty bill', async () => {
  assert.equal((await billing.finishBill()).reason, 'empty');
  billing.addLine(buildLine(P.egg, { qty: 3000 }).line);
  billing.setReceived(2500);
  const r = await billing.finishBill();
  assert.ok(r.ok);
  assert.equal(r.record.total, 2100);
  assert.equal(r.record.change, 400);
  assert.equal(billing.getBill().items.length, 0);
  assert.equal((await billing.listBills()).length, 1);
});

test('unfinished bill is restored after reopening the app', async () => {
  billing.addLine(buildLine(P.soap, { qty: 1000 }).line);
  await new Promise((r) => setTimeout(r, 30));
  billing.clearBill();
  await new Promise((r) => setTimeout(r, 30));
  await billing.loadActiveBill();                      // clearBill saved an empty draft…
  assert.equal(billing.getBill().items.length, 0);
  billing.addLine(buildLine(P.soap, { qty: 1000 }).line);
  await new Promise((r) => setTimeout(r, 30));
  await storage.closeDatabase();
  await billing.loadActiveBill();
  assert.equal(billing.getBill().items[0].productName, 'సంతూర్ సోప్');
});

// "₹ రూపాయల ప్రకారం" option in the bill editor: rupees -> quantity -> normal priced line
const byRupees = (product, rupees, variantId = null) => {
  const q = moneyToQuantity(product, rupees * 100, variantId);
  return q.type === 'quantity'
    ? buildLine(product, { qty: q.base, unit: 'g' }).line
    : buildLine(product, { variantId, qty: q.count * 1000 }).line;
};

test('rupees option: ₹40 of toor dal (₹160/kg) = 250 g, line total ₹40', () => {
  const line = byRupees(P.toor, 40);
  assert.equal(formatQty(line.qty, 'weight'), '250 గ్రాములు');
  assert.equal(line.total, 4000);
  assert.equal(lineDetail(line), '250 గ్రాములు @ ₹160/కిలో');
});

test('rupees option: ₹20 of eggs (₹7 each) = 2 eggs (₹14), ₹6 left over', () => {
  const q = moneyToQuantity(P.egg, 2000);
  assert.deepEqual(q, { type: 'count', count: 2, leftover: 600 });
  assert.equal(byRupees(P.egg, 20).total, 1400);
});

test('rupees option: ₹30 on a ₹10 packet variant = 3 packets; ₹5 of a ₹10 packet = nothing', () => {
  const v10 = P.agar.variants.find((v) => v.price === 1000);
  assert.equal(byRupees(P.agar, 30, v10.id).total, 3000);
  assert.equal(moneyToQuantity(P.agar, 500, v10.id).count, 0);
});

test('rupees option: oil by rate ₹75 = 500 ml; variant-only product needs a variant', () => {
  assert.equal(formatQty(moneyToQuantity({ ...P.oil }, 7500).base, 'volume'), '500 మి.లీ.');
  assert.equal(moneyToQuantity(P.ghee, 500), null);
});

test('rupees option: awkward amounts round to 0.1 g and the bill shows the real price', () => {
  const line = byRupees(P.toor, 10);                   // 62.5 g exactly
  assert.equal(formatQty(line.qty, 'weight'), '62.5 గ్రాములు');
  assert.equal(line.total, 1000);
  const odd = byRupees(P.rice, 7);                     // 87.5 g at ₹80/kg
  assert.equal(odd.total, 700);
});

test('rupees option: the line total is EXACTLY the rupees asked (₹20 of a ₹170/kg item = ₹20, not ₹19.99)', () => {
  const dal = buildProduct({ nameTe: 'పప్పు', pricing: 'weight', price: 17000 }).product;
  const r = lineForMoney(dal, 2000);
  assert.equal(formatQty(r.line.qty, 'weight'), '117.6 గ్రాములు');
  assert.equal(r.line.total, 2000);
  assert.equal(lineForMoney(dal, 0).error, 'qty');                    // zero rupees is rejected
  assert.equal(lineForMoney(P.ghee, 500).error, 'variant');          // must choose a variant
  const eggs = lineForMoney(P.egg, 2000);                            // ₹20 → 2 eggs = ₹14, ₹6 left
  assert.equal(eggs.line.total, 1400);
  assert.equal(eggs.leftover, 600);
});

test('a damaged saved draft bill is ignored instead of crashing the app', async () => {
  for (const bad of [{ items: [{ foo: 1 }] }, { items: 'x' }, { items: [], received: 'abc' }, { items: [null] }, 42, 'text']) {
    billing.clearBill();
    await new Promise((r) => setTimeout(r, 20));
    await storage.setSetting('activeBill', bad);
    await billing.loadActiveBill();
    assert.deepEqual(billing.getBill().items, [], JSON.stringify(bad));
    assert.equal(billing.summary().total, 0);
  }
});
