// bill-view.js — customer bill screen: pick items from the list, enter quantity OR rupees,
// see total & change. Rules/prices live in billing.js + pricing.js.

import * as billing from '../billing.js';
import * as products from '../products.js';
import * as storage from '../storage.js';
import * as calc from '../calculator.js';
import {
  buildLine, lineDetail, formatMoney, parseMoney, amountToBase, formatInUnit, fmtScaled,
  kindOfPricing, rateLabel, rateOf, lineForMoney, formatQty, UNITS,
} from '../pricing.js';
import { openHistory } from './settings-view.js';
import { h, icon, btn, clear, toast, openSheet, confirmDialog, chip, keypad, pickProduct, variantChips } from '../ui.js';

export function renderBill(container) {
  const addBtn = btn('వస్తువు జోడించు', { cls: 'btn-primary btn-xl', ico: 'plus', onClick: () => openItemEditor({}) });
  const historyBtn = btn('పాత బిల్లులు', { cls: 'btn-outline btn-xl history-btn', onClick: openHistory });
  const itemsHead = h('div', { class: 'items-head' });
  const itemsBox = h('div', { class: 'bill-items' });

  // slim bar: total + (change, once the customer's money has been entered) + payment button
  const totalEl = h('div', { class: 'sum-total-val' });
  const changeTag = h('div', { class: 'sum-tag', hidden: true });
  const payBtn = btn('చెల్లింపు', { cls: 'btn-primary pay-btn', ico: 'check', onClick: openPaymentSheet });
  const summary = h('section', { class: 'bill-summary bar' },
    h('div', { class: 'sum-total' }, h('div', { class: 'sum-label' }, 'మొత్తం'), totalEl, changeTag), payBtn);

  container.append(h('div', { class: 'bill-scroll' }, h('div', { class: 'action-row' }, addBtn, historyBtn), itemsHead, itemsBox), summary);

  function drawItems() {
    const b = billing.getBill();
    clear(itemsHead); clear(itemsBox);
    if (!b.items.length) {
      itemsBox.append(h('div', { class: 'empty-state small' },
        h('p', { class: 'empty-title' }, 'బిల్లు ఖాళీగా ఉంది'),
        h('p', {}, 'పైన "వస్తువు జోడించు" నొక్కి, జాబితా నుండి వస్తువును ఎంచుకోండి.')));
      return;
    }
    itemsHead.append(h('h2', {}, `బిల్లు (${b.items.length})`), btn('తుడిచేయి', { cls: 'btn-ghost btn-sm', ico: 'trash', onClick: onClearBill }));
    b.items.forEach((it, i) => itemsBox.append(itemCard(it, i)));
  }

  function itemCard(it, index) {
    return h('article', { class: 'item' },
      h('button', { type: 'button', class: 'item-main item-tap', onclick: () => openItemEditor({ item: it }), 'aria-label': `${it.productName} మార్చండి` },
        h('div', { class: 'item-title' }, h('span', { class: 'item-no' }, index + 1), it.productName, it.variantName ? h('span', { class: 'item-variant' }, ` (${it.variantName})`) : null),
        h('div', { class: 'item-detail' }, lineDetail(it))),
      h('div', { class: 'item-total' }, formatMoney(it.total)),
      h('div', { class: 'item-actions' },
        iconBtn('edit', 'మార్చండి', () => openItemEditor({ item: it })),
        iconBtn('trash', 'తొలగించు', () => removeWithUndo(it.id))));
  }

  function drawSummary() {
    const s = billing.summary();
    totalEl.textContent = formatMoney(s.total);
    payBtn.disabled = s.lineCount === 0;
    changeTag.hidden = !s.hasReceived || s.lineCount === 0;
    if (!changeTag.hidden) {
      changeTag.className = `sum-tag ${s.status === 'short' ? 'short' : 'ok'}`;
      changeTag.textContent = s.status === 'short' ? `ఇంకా ఇవ్వాలి ${formatMoney(s.due)}` : `తిరిగి ఇవ్వాలి ${formatMoney(s.change)}`;
    }
  }

  const redraw = () => { drawItems(); drawSummary(); };
  const unsub = billing.subscribe(redraw);
  redraw();
  return () => unsub();
}

// ---- payment panel: only opened when the shopkeeper asks for it -------------------------

function openPaymentSheet() {
  let input = '';
  const b0 = billing.getBill();
  if (b0.received != null) input = String(b0.received / 100);

  const totalEl = h('div', { class: 'pay-total' });
  const recvEl = h('div', { class: 'calc-value qty-value' });
  const changeLabel = h('div', { class: 'sum-change-label' });
  const changeVal = h('div', { class: 'sum-change-val' });
  const changeBox = h('div', { class: 'pay-change' }, changeLabel, changeVal);
  const cashChips = h('div', { class: 'chips scroll-x cash' });
  const root = h('div', { class: 'editor pay' },
    h('div', { class: 'pay-row' }, h('span', { class: 'sum-label' }, 'మొత్తం'), totalEl),
    h('div', { class: 'qty-block' }, h('div', { class: 'calc-label' }, 'కస్టమర్ ఇచ్చింది'),
      h('div', { class: 'qty-row' }, h('span', { class: 'calc-prefix' }, '₹'), recvEl), cashChips),
    changeBox,
    keypad((k) => { input = calc.pressKey({ input, mode: calc.MODES.MONEY_TO_QTY }, k).input; billing.setReceived(input === '' ? null : parseMoney(input)); }));

  const finishBtn = btn('బిల్లు పూర్తి', { cls: 'btn-primary', ico: 'check', onClick: async () => { if (await finishBill()) sheet.close(); } });

  function draw() {
    const s = billing.summary();
    totalEl.textContent = formatMoney(s.total);
    recvEl.textContent = input || '0';
    changeBox.className = `pay-change ${s.hasReceived ? (s.status === 'short' ? 'short' : 'ok') : 'idle'}`;
    if (!s.hasReceived) { changeLabel.textContent = 'తిరిగి ఇవ్వాలి'; changeVal.textContent = '—'; }
    else if (s.status === 'short') { changeLabel.textContent = 'ఇంకా ఇవ్వాలి'; changeVal.textContent = formatMoney(s.due); }
    else { changeLabel.textContent = 'తిరిగి ఇవ్వాలి'; changeVal.textContent = formatMoney(s.change); }
    clear(cashChips);
    cashChips.append(chip('సరిగ్గా', billing.getBill().received === s.total, () => setAmount(s.total), 'chip-exact'));
    [10, 20, 50, 100, 200, 500].forEach((n) => cashChips.append(chip(`₹${n}`, billing.getBill().received === n * 100, () => setAmount(n * 100), 'chip-quick')));
  }
  const setAmount = (paise) => { input = String(paise / 100); billing.setReceived(paise); };

  const unsub = billing.subscribe(draw);
  const sheet = openSheet({
    title: 'చెల్లింపు · చిల్లర', body: root,
    footer: [btn('వెనక్కి', { cls: 'btn-ghost', onClick: () => sheet.close() }), finishBtn],
    onClose: unsub,
  });
  draw();
}

const iconBtn = (name, label, onClick) => h('button', { type: 'button', class: 'icon-btn', 'aria-label': label, onclick: onClick }, icon(name));

// ---- bill-level actions ----------------------------------------------------------

function removeWithUndo(id) {
  const removed = billing.removeItem(id);
  if (!removed) return;
  toast('వస్తువు తొలగించబడింది', { action: { label: 'వెనక్కి', onClick: () => billing.restoreItem(removed) } });
}

async function onClearBill() {
  if (await confirmDialog('ఈ బిల్లులోని వస్తువులన్నీ తుడిచేయాలా?', { yes: 'తుడిచేయి', danger: true, title: 'బిల్లు తుడిచేయడం' })) billing.clearBill();
}

/** Returns true when the bill was finished. */
async function finishBill() {
  const s = billing.summary();
  if (s.lineCount === 0) return false;
  if (s.hasReceived && s.status === 'short') {
    if (!(await confirmDialog(`ఇంకా ${formatMoney(s.due)} తక్కువ ఇచ్చారు. అయినా బిల్లు పూర్తి చేయాలా?`, { yes: 'పూర్తి చేయి', no: 'వెనక్కి' }))) return false;
  }
  const saveHistory = await storage.getSetting('historyEnabled', true);
  try {
    const r = await billing.finishBill({ saveHistory });
    if (r.ok) toast(`బిల్లు పూర్తయింది ✔  ${formatMoney(r.record.total)}`);
    return r.ok;
  } catch {
    toast('బిల్లు సేవ్ కాలేదు, మళ్ళీ ప్రయత్నించండి', { kind: 'warn' });
    return false;
  }
}

// ---- item editor (add / edit) ---------------------------------------------------------
// Two ways to say "how much": by quantity (kg/g/litre/ml/count) or by rupees ("₹40 worth").

export function openItemEditor({ item = null }) {
  const st = { product: null, variantId: null, mode: 'qty', qtyStr: '', moneyStr: '', unit: 'g' };

  const countMode = () => !!st.product && (!!st.variantId || kindOfPricing(st.product.pricing) === 'piece');
  const defaultUnit = (p) => (kindOfPricing(p.pricing) === 'weight' ? 'g' : kindOfPricing(p.pricing) === 'volume' ? 'ml' : 'pc');

  function setProduct(p) {
    st.product = p;
    st.variantId = p.pricing === 'variants' && p.variants.length === 1 ? p.variants[0].id : null;
    st.unit = defaultUnit(p);
    st.qtyStr = ''; st.moneyStr = '';
  }

  if (item) {
    st.product = products.getProduct(item.productId);
    if (st.product) {
      st.variantId = item.variantId; st.unit = item.unit;
      st.qtyStr = item.kind === 'piece' ? fmtScaled(item.qty) : formatInUnit(item.qty, item.unit);
    }
  }

  const root = h('div', { class: 'editor' });
  let sheet;

  /** Result for the current inputs: null (nothing yet) | { ok:false, error } | { ok:true, line, leftover? } */
  function current() {
    if (!st.product) return null;
    if (st.mode === 'money') {
      const money = parseMoney(st.moneyStr);
      if (!money) return null;
      const r = lineForMoney(st.product, money, st.variantId);
      return r.ok ? { ...r, money } : r;
    }
    if (!st.qtyStr || st.qtyStr === '.') return null;
    const q = countMode() ? amountToBase(st.qtyStr, 'pc') : amountToBase(st.qtyStr, st.unit);
    if (!q) return null;
    const r = buildLine(st.product, { variantId: st.variantId, qty: q, unit: countMode() ? undefined : st.unit });
    return r.ok ? r : { ok: false, error: r.error };
  }

  async function chooseProduct() {
    const p = await pickProduct({ title: 'వస్తువు ఎంచుకోండి' });
    if (p) { setProduct(p); draw(); }
    return p;
  }

  const keyHandler = (k) => {
    if (st.mode === 'money') st.moneyStr = calc.pressKey({ input: st.moneyStr, mode: calc.MODES.MONEY_TO_QTY }, k).input;
    else st.qtyStr = calc.pressKey({ input: st.qtyStr, mode: calc.MODES.QTY_TO_MONEY }, k).input;
    draw();
  };

  function draw() {
    clear(root);
    const p = st.product;
    root.append(h('button', { type: 'button', class: 'select-card', onclick: chooseProduct },
      h('span', { class: 'select-value' }, p ? p.name : (item ? `${item.productName} (తొలగించబడింది)` : 'వస్తువును ఎంచుకోండి')),
      p ? h('span', { class: 'select-sub' }, p.pricing === 'variants' ? 'సైజు ఎంచుకోండి' : rateLabel(p)) : null,
      h('span', { class: 'select-chevron' }, icon('search'))));
    if (!p) return;

    if (p.variants.length) {
      root.append(variantChips(p, st.variantId, (id) => { st.variantId = id; st.qtyStr = ''; st.unit = defaultUnit(p); draw(); },
        { allowRate: !!rateOf(p), rateText: p.pricing === 'weight' ? 'కిలో ధర ప్రకారం' : p.pricing === 'volume' ? 'లీటరు ధర ప్రకారం' : 'ఒక్కోటి ధర ప్రకారం' }));
    }

    // how much? — by quantity or by rupees
    root.append(h('div', { class: 'seg', role: 'tablist' },
      segBtn('పరిమాణం', st.mode === 'qty', () => { st.mode = 'qty'; draw(); }),
      segBtn('₹ రూపాయలు', st.mode === 'money', () => { st.mode = 'money'; draw(); })));

    const count = countMode();
    if (st.mode === 'qty') {
      const units = !count && kindOfPricing(p.pricing) !== 'piece' ? (kindOfPricing(p.pricing) === 'weight' ? ['g', 'kg'] : ['ml', 'l']) : [];
      root.append(h('div', { class: 'qty-block' },
        h('div', { class: 'calc-label' }, count ? 'ఎన్ని?' : 'ఎంత పరిమాణం?'),
        h('div', { class: 'qty-row' },
          count ? h('button', { type: 'button', class: 'step', 'aria-label': 'తగ్గించు', onclick: () => step(-1) }, icon('minus')) : null,
          h('div', { class: 'calc-value qty-value' }, st.qtyStr || '0'),
          count ? h('button', { type: 'button', class: 'step', 'aria-label': 'పెంచు', onclick: () => step(1) }, icon('plus')) : null,
          units.length ? h('div', { class: 'chips unit-chips' }, units.map((u) => chip(UNITS[u].te, st.unit === u, () => { st.unit = u; st.qtyStr = ''; draw(); }))) : null),
        h('div', { class: 'chips scroll-x quick-row' }, quickValues(count, st.unit).map(([label, value]) => chip(label, st.qtyStr === value, () => { st.qtyStr = value; draw(); }, 'chip-quick')))));
    } else {
      root.append(h('div', { class: 'qty-block' },
        h('div', { class: 'calc-label' }, 'ఎన్ని రూపాయలకు కావాలి?'),
        h('div', { class: 'qty-row' }, h('span', { class: 'calc-prefix' }, '₹'), h('div', { class: 'calc-value qty-value' }, st.moneyStr || '0')),
        h('div', { class: 'chips scroll-x' }, [5, 10, 20, 50, 100, 200].map((n) => chip(`₹${n}`, false, () => { st.moneyStr = String(n); draw(); }, 'chip-quick')))));
    }

    const r = current();
    const preview = h('div', { class: `calc-result ${r && r.ok ? 'has' : ''}`, 'aria-live': 'polite' });
    if (p.pricing === 'variants' && !st.variantId) preview.append(h('div', { class: 'calc-hint' }, 'పైన సైజు ఎంచుకోండి'));
    else if (!r) preview.append(h('div', { class: 'calc-hint' }, 'కింద నంబర్లు నొక్కండి'));
    else if (!r.ok) preview.append(h('div', { class: 'calc-hint warn' }, r.error === 'integer' ? 'ఇది పూర్తి సంఖ్యలో కావాలి' : r.error === 'small' ? 'ఈ రూపాయలకు ఒక్కటి కూడా రాదు' : 'ఈ లెక్క చేయలేను'));
    else {
      if (st.mode === 'money') {
        preview.append(h('div', { class: 'calc-answer' }, qtyText(r.line)));
        preview.append(h('div', { class: 'calc-detail' }, `${lineDetail(r.line)} = ${formatMoney(r.line.total)}`));
      } else {
        preview.append(h('div', { class: 'calc-answer' }, formatMoney(r.line.total)));
        preview.append(h('div', { class: 'calc-detail' }, lineDetail(r.line)));
      }
      if (r.leftover) preview.append(h('div', { class: 'calc-detail' }, `మిగిలింది ${formatMoney(r.leftover)}`));
    }
    root.append(preview, keypad(keyHandler));
    saveBtn.disabled = !(r && r.ok);
  }

  function step(d) {
    const cur = amountToBase(st.qtyStr || '0', 'pc') || 0;
    const next = Math.max(0, cur + d * 1000);
    st.qtyStr = next ? fmtScaled(next) : '';
    draw();
  }

  function save() {
    const r = current();
    if (!r || !r.ok) return;
    if (item) billing.replaceItem(item.id, r.line); else billing.addLine(r.line, 'manual');
    products.touchProduct(st.product.id);
    sheet.close();
    toast(item ? 'మార్చాను ✔' : 'జోడించాను ✔');
  }

  const saveBtn = btn(item ? 'సేవ్ చేయి' : 'జోడించు', { cls: 'btn-primary', ico: 'check', onClick: save });
  sheet = openSheet({
    title: item ? 'వస్తువు మార్చండి' : 'వస్తువు జోడించండి',
    body: root,
    footer: [btn('రద్దు', { cls: 'btn-ghost', onClick: () => sheet.close() }), saveBtn],
  });
  draw();
  if (!st.product && !item) chooseProduct().then((p) => { if (!p && !st.product) sheet.close(); });
  return sheet;
}

/** Quick-pick quantities: grams/ml -> 50…500, kilo/litre -> ¼ ½ ¾ 1 2 5, counted items -> 1…12 */
function quickValues(isCount, unit) {
  if (isCount) return [1, 2, 3, 5, 6, 10, 12].map((n) => [String(n), String(n)]);
  if (unit === 'g' || unit === 'ml') return [50, 100, 200, 250, 500].map((n) => [String(n), String(n)]);
  return [['¼', '0.25'], ['½', '0.5'], ['¾', '0.75'], ['1', '1'], ['2', '2'], ['5', '5']];
}

/** Quantity of a priced line as text: '250 గ్రాములు', '2 పీస్', '3 ప్యాకెట్లు' */
function qtyText(line) {
  if (line.kind !== 'piece') return formatQty(line.qty, line.kind);
  return `${fmtScaled(line.qty)} ${line.variantId || line.pricing === 'fixed' ? 'ప్యాకెట్లు' : 'పీస్'}`;
}

function segBtn(label, active, onClick) {
  return h('button', { type: 'button', role: 'tab', 'aria-selected': String(active), class: `seg-btn ${active ? 'active' : ''}`, onclick: onClick }, label);
}
