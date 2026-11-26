// calculator.js — state machine behind the two-way calculator. No DOM.
// All arithmetic is delegated to pricing.js.

import {
  UNITS, KIND_UNITS, kindOfPricing, findVariant, moneyToQuantity, quantityToMoney,
  parseMoney, amountToBase, formatMoney, formatQty, fmtScaled, rateOf,
} from './pricing.js';

export const MODES = { MONEY_TO_QTY: 'money', QTY_TO_MONEY: 'qty' };

export function newCalc(product = null) {
  return { product, variantId: null, mode: MODES.MONEY_TO_QTY, input: '', unit: product ? defaultUnit(product) : 'kg' };
}

function defaultUnit(product) {
  const kind = kindOfPricing(product.pricing);
  return kind === 'weight' ? 'g' : kind === 'volume' ? 'ml' : 'pc';
}

export function unitsFor(state) {
  if (!state.product || state.variantId) return [];
  const kind = kindOfPricing(state.product.pricing);
  return KIND_UNITS[kind].length > 1 ? KIND_UNITS[kind] : [];
}

export function selectProduct(state, product) {
  const variantId = product.pricing === 'variants' && product.variants.length === 1 ? product.variants[0].id : null;
  return { ...newCalc(product), mode: state.mode, variantId };
}

export function selectVariant(state, variantId) {
  return { ...state, variantId, input: '' };
}

export function setMode(state, mode) { return { ...state, mode, input: '' }; }
export function setUnit(state, unit) { return { ...state, unit }; }

/** Apply a keypad key: '0'-'9', '.', 'back', 'clear' */
export function pressKey(state, key) {
  let s = state.input;
  const decimals = state.mode === MODES.MONEY_TO_QTY ? 2 : 3;
  if (key === 'clear') s = '';
  else if (key === 'back') s = s.slice(0, -1);
  else if (key === '.') { if (!s.includes('.')) s = (s || '0') + '.'; }
  else if (/^\d$/.test(key)) {
    if (s === '0') s = key;
    else {
      const frac = s.split('.')[1];
      if (frac !== undefined && frac.length >= decimals) return state;
      if (s.replace('.', '').length >= 9) return state;
      s += key;
    }
  }
  return { ...state, input: s };
}

export function setInput(state, input) { return { ...state, input }; }

/**
 * What to show. Returns null until there is a product and a valid number.
 * { headline, detail } — strings ready for display.
 */
export function compute(state) {
  const { product, variantId, mode, input, unit } = state;
  if (!product) return { error: 'product' };
  if (product.pricing === 'variants' && !variantId) return { error: 'variant' };
  if (input === '' || input === '.') return null;
  const variant = variantId ? findVariant(product, variantId) : null;

  if (mode === MODES.MONEY_TO_QTY) {
    const money = parseMoney(input);
    if (money == null) return null;
    const q = moneyToQuantity(product, money, variantId);
    if (!q) return null;
    if (q.type === 'quantity') return { headline: formatQty(q.base, q.kind), detail: `${formatMoney(money)} → ${formatQty(q.base, q.kind)}` };
    const unitName = variant || product.pricing === 'fixed' ? 'ప్యాకెట్లు' : 'పీస్';
    return {
      headline: `${q.count} ${unitName}`,
      detail: q.leftover ? `మిగిలింది ${formatMoney(q.leftover)}` : '',
    };
  }

  // quantity -> money
  const isCount = !!variant || kindOfPricing(product.pricing) === 'piece';
  const base = isCount ? amountToBase(input, 'pc') : amountToBase(input, unit);
  if (base == null || base === 0) return null;
  const total = quantityToMoney(product, base, variantId);
  if (total == null) return null;
  const qtyText = isCount ? fmtScaled(base) : formatQty(base, UNITS[unit].kind);
  return { headline: formatMoney(total), detail: `${qtyText} → ${formatMoney(total)}`, total };
}

/** Short description of the selected rate, for the header of the calculator. */
export function describeSelection(state) {
  const { product, variantId } = state;
  if (!product) return '';
  const v = variantId ? findVariant(product, variantId) : null;
  if (v) return formatMoney(v.price);
  const r = rateOf(product);
  return r ? formatMoney(r.price) : '';
}
