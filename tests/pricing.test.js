import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  moneyToQuantity, quantityToMoney, amountToBase, parseMoney, formatMoney, formatQty, buildLine,
  billTotal, settle, lineDetail, roundDiv,
} from '../js/pricing.js';
import { makeProducts } from './fixtures.js';
import { newCalc, selectProduct, pressKey, setMode, setUnit, compute, MODES } from '../js/calculator.js';

const P = makeProducts();
const g = (n) => n * 1000;               // grams -> base units (mg)

test('weight: ₹160/kg — ₹40 = 250g, ₹20 = 125g, ₹80 = 500g, ₹160 = 1kg', () => {
  const q = (rupees) => moneyToQuantity(P.toor, rupees * 100);
  assert.equal(q(40).base, g(250));
  assert.equal(q(20).base, g(125));
  assert.equal(q(80).base, g(500));
  assert.equal(q(160).base, g(1000));
  assert.equal(formatQty(q(40).base, 'weight'), '250 గ్రాములు');
  assert.equal(formatQty(q(160).base, 'weight'), '1 కిలో');
});

test('weight: ₹160/kg — 500g = ₹80, 100g = ₹16, 250g = ₹40, 1kg = ₹160', () => {
  assert.equal(quantityToMoney(P.toor, g(500)), 8000);
  assert.equal(quantityToMoney(P.toor, g(100)), 1600);
  assert.equal(quantityToMoney(P.toor, g(250)), 4000);
  assert.equal(quantityToMoney(P.toor, amountToBase('1', 'kg')), 16000);
});

test('weight: fractional results are rounded to 0.1 g (₹10 @ ₹160/kg = 62.5 g)', () => {
  const r = moneyToQuantity(P.toor, 1000);
  assert.equal(formatQty(r.base, 'weight'), '62.5 గ్రాములు');
});

test('volume: ₹150/litre — 500ml = ₹75, 250ml = ₹37.50', () => {
  const o = { ...P.oil };                               // use the rate, not the variants
  assert.equal(quantityToMoney(o, amountToBase('500', 'ml')), 7500);
  assert.equal(quantityToMoney(o, amountToBase('250', 'ml')), 3750);
  assert.equal(formatMoney(3750), '₹37.50');
  assert.equal(formatMoney(7500), '₹75');
});

test('piece: 3 eggs × ₹7 = ₹21', () => {
  assert.equal(quantityToMoney(P.egg, 3000), 2100);
  const r = buildLine(P.egg, { qty: 3000 });
  assert.equal(r.line.total, 2100);
  assert.equal(lineDetail(r.line), '3 × ₹7');
});

test('piece: money -> count with leftover (₹20 = 2 eggs, ₹6 left)', () => {
  assert.deepEqual(moneyToQuantity(P.egg, 2000), { type: 'count', count: 2, leftover: 600 });
});

test('packages: 2 × ₹40 soap = ₹80; 1 × ₹5 ghee packet = ₹5', () => {
  assert.equal(buildLine(P.soap, { qty: 2000 }).line.total, 8000);
  const ghee5 = P.ghee.variants.find((v) => v.price === 500);
  assert.equal(buildLine(P.ghee, { variantId: ghee5.id, qty: 1000 }).line.total, 500);
});

test('variants are NOT proportional: 500ml packet is ₹78 not ₹75', () => {
  const v500 = P.oil.variants.find((v) => v.unit === 'ml' && v.qty === amountToBase('500', 'ml'));
  assert.equal(buildLine(P.oil, { variantId: v500.id, qty: 1000 }).line.total, 7800);
  assert.equal(moneyToQuantity(P.oil, 7800, v500.id).count, 1);
});

test('variant-only product cannot be priced without choosing a variant', () => {
  assert.deepEqual(buildLine(P.ghee, { qty: 1000 }), { ok: false, error: 'variant' });
});

test('fixed-price products only allow whole counts; wrong unit family is rejected', () => {
  assert.equal(buildLine(P.cig, { qty: 3000 }).line.total, 900);
  assert.equal(buildLine(P.cig, { qty: 1500 }).error, 'integer');
  assert.equal(buildLine(P.toor, { qty: 500, unit: 'ml' }).error, 'unit');
  assert.equal(buildLine(P.toor, { qty: 0 }).error, 'qty');
});

test('mixed bill: 3 eggs + 2 soaps + 500g rice = ₹141', () => {
  const lines = [
    buildLine(P.egg, { qty: 3000 }).line,
    buildLine(P.soap, { qty: 2000 }).line,
    buildLine(P.rice, { qty: g(500), unit: 'g' }).line,
  ];
  assert.deepEqual(lines.map((l) => l.total), [2100, 8000, 4000]);
  assert.equal(billTotal(lines), 14100);
  assert.equal(formatMoney(billTotal(lines)), '₹141');
  assert.equal(lineDetail(lines[2]), '500 గ్రాములు @ ₹80/కిలో');
});

test('payment: change, exact and short', () => {
  assert.deepEqual(settle(14100, 15000), { status: 'change', change: 900, due: 0 });
  assert.deepEqual(settle(14100, 14100), { status: 'exact', change: 0, due: 0 });
  assert.deepEqual(settle(14100, 10000), { status: 'short', change: 0, due: 4100 });
  assert.deepEqual(settle(14100, null), { status: 'short', change: 0, due: 14100 });
});

test('integer parsing: no floating point drift (₹0.10 + ₹0.20 style inputs)', () => {
  assert.equal(parseMoney('0.1'), 10);
  assert.equal(parseMoney('0.29'), 29);
  assert.equal(parseMoney('19.99'), 1999);
  assert.equal(parseMoney('1.999'), null);
  assert.equal(parseMoney('abc'), null);
  assert.equal(parseMoney('౧౫'), 1500);                 // Telugu digits
  assert.equal(amountToBase('0.25', 'kg'), 250000);
  assert.equal(roundDiv(5, 2), 3);
});

test('calculator state machine — keypad to result (both directions)', () => {
  let s = selectProduct(newCalc(), P.toor);
  for (const k of ['4', '0']) s = pressKey(s, k);
  assert.equal(compute(s).headline, '250 గ్రాములు');          // ₹40 -> 250g

  s = setMode(s, MODES.QTY_TO_MONEY);
  s = setUnit(s, 'g');
  for (const k of ['1', '0', '0']) s = pressKey(s, k);
  assert.equal(compute(s).headline, '₹16');                    // 100g -> ₹16

  s = setUnit(setMode(s, MODES.QTY_TO_MONEY), 'kg');
  s = pressKey(pressKey(pressKey(s, '.'), '2'), '5');
  assert.equal(compute(s).headline, '₹40');                    // 0.25kg -> ₹40
  s = pressKey(pressKey(s, '1'), '9');                         // 3 decimals allowed, 4th ignored
  assert.equal(s.input, '0.251');
  assert.equal(compute(s).headline, '₹40.16');                 // 251 g × ₹160/kg
});
