// calculator-view.js — two-way calculator UI. All maths is in calculator.js / pricing.js.

import * as calc from '../calculator.js';
import * as products from '../products.js';
import { h, clear, btn, chip, keypad, pickProduct, variantChips, icon } from '../ui.js';
import { UNITS, rateLabel } from '../pricing.js';

let state = calc.newCalc();          // survives tab switches

export function renderCalculator(container) {
  const root = h('div', { class: 'calc editor' });
  container.append(root);

  // refresh the product from storage (price may have been edited since)
  if (state.product) {
    const fresh = products.getProduct(state.product.id);
    state = fresh && fresh.active ? { ...state, product: fresh } : calc.newCalc();
  }

  const update = (next) => { state = next; draw(); };

  async function choose() {
    const p = await pickProduct({ title: 'ఏ వస్తువుకు లెక్క?' });
    if (!p) return;
    products.touchProduct(p.id);
    update(calc.selectProduct(state, p));
  }

  function draw() {
    clear(root);
    const { product, mode } = state;
    const isMoney = mode === calc.MODES.MONEY_TO_QTY;

    // product selector
    root.append(h('button', { type: 'button', class: 'select-card', onclick: choose },
      h('span', { class: 'select-value' }, product ? product.name : 'వస్తువును ఎంచుకోండి'),
      product ? h('span', { class: 'select-sub' }, product.pricing === 'variants' ? 'సైజు ఎంచుకోండి' : rateLabel(product)) : null,
      h('span', { class: 'select-chevron' }, icon('search'))));

    if (product && product.variants.length) {
      root.append(variantChips(product, state.variantId, (id) => update(calc.selectVariant(state, id)),
        { allowRate: product.pricing !== 'variants', rateText: product.pricing === 'weight' ? 'కిలో ధర ప్రకారం' : product.pricing === 'volume' ? 'లీటరు ధర ప్రకారం' : 'ఒక్కోటి ధర ప్రకారం' }));
    }

    // mode toggle
    root.append(h('div', { class: 'seg', role: 'tablist' },
      segBtn('₹ ఇస్తే → ఎంత వస్తుంది?', isMoney, () => update(calc.setMode(state, calc.MODES.MONEY_TO_QTY))),
      segBtn('ఎంత కావాలి → ₹ ఎంత?', !isMoney, () => update(calc.setMode(state, calc.MODES.QTY_TO_MONEY)))));

    // input display
    const units = isMoney ? [] : calc.unitsFor(state);
    const unitLabel = isMoney ? '' : unitSuffix();
    root.append(h('div', { class: 'calc-display' },
      h('div', { class: 'calc-label' }, isMoney ? 'ఎన్ని రూపాయలు?' : 'ఎంత పరిమాణం?'),
      h('div', { class: 'calc-input' },
        isMoney ? h('span', { class: 'calc-prefix' }, '₹') : null,
        h('span', { class: 'calc-value' }, state.input || '0'),
        !isMoney ? h('span', { class: 'calc-suffix' }, unitLabel) : null),
      units.length ? h('div', { class: 'chips' }, units.map((u) => chip(UNITS[u].te, state.unit === u, () => update(calc.setUnit(state, u))))) : null));

    // result
    const res = calc.compute(state);
    const resBox = h('div', { class: `calc-result ${res && res.headline ? 'has' : ''}`, 'aria-live': 'polite' });
    if (res && res.error === 'product') resBox.append(h('div', { class: 'calc-hint' }, 'ముందు వస్తువును ఎంచుకోండి'));
    else if (res && res.error === 'variant') resBox.append(h('div', { class: 'calc-hint' }, 'పైన సైజు ఎంచుకోండి'));
    else if (!res) resBox.append(h('div', { class: 'calc-hint' }, 'కింద నంబర్లు నొక్కండి'));
    else resBox.append(h('div', { class: 'calc-answer' }, res.headline), res.detail ? h('div', { class: 'calc-detail' }, res.detail) : null);
    root.append(resBox);

    // quick amounts
    root.append(h('div', { class: 'chips quick scroll-x' }, chip('తుడిచేయి', false, () => update(calc.setInput(state, '')), 'chip-clear'), quickValues().map((q) => chip(q.label, false, () => update(calc.setInput(state, q.value)), 'chip-quick'))));

    root.append(keypad((k) => update(calc.pressKey(state, k))));
  }

  function unitSuffix() {
    const { product, variantId } = state;
    if (!product) return '';
    if (variantId || product.pricing === 'piece' || product.pricing === 'fixed' || product.pricing === 'variants') return variantId && product.pricing !== 'fixed' ? 'ప్యాకెట్లు' : 'సంఖ్య';
    return UNITS[state.unit].te;
  }

  function quickValues() {
    if (state.mode === calc.MODES.MONEY_TO_QTY) return [5, 10, 20, 50, 100, 200, 500].map((n) => ({ label: `₹${n}`, value: String(n) }));
    const { product, variantId } = state;
    if (!product) return [];
    const count = variantId || product.pricing === 'piece' || product.pricing === 'fixed' || product.pricing === 'variants';
    if (count) return [1, 2, 3, 5, 6, 10, 12].map((n) => ({ label: String(n), value: String(n) }));
    if (state.unit === 'g' || state.unit === 'ml') return [50, 100, 200, 250, 500].map((n) => ({ label: String(n), value: String(n) }));
    return [['¼', '0.25'], ['½', '0.5'], ['¾', '0.75'], ['1', '1'], ['2', '2'], ['5', '5']].map(([label, value]) => ({ label, value }));
  }

  draw();
}

function segBtn(label, active, onClick) {
  return h('button', { type: 'button', role: 'tab', 'aria-selected': String(active), class: `seg-btn ${active ? 'active' : ''}`, onclick: onClick }, label);
}
