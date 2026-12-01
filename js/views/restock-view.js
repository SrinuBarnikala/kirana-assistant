// restock-view.js — "కొనుగోలు": register items that are about to run out and must be bought.
// Shows what the shopkeeper has to PAY (cost price), what the stock is WORTH (selling price) and the PROFIT.
// All maths is in pricing.js (restockLine / restockTotals); list state in restock.js.
// Customer bills never use cost prices — this screen is the only place that does.

import * as restock from '../restock.js';
import * as products from '../products.js';
import * as calc from '../calculator.js';
import {
  restockTotals, restockDetail, formatMoney, amountToBase, formatInUnit, fmtScaled,
  kindOfPricing, rateOf, costPriceOf, costRateLabel, formatQty, UNITS, restockLine, bundleOf,
} from '../pricing.js';
import { openProductEditor } from './products-view.js';
import { h, icon, btn, clear, toast, openSheet, confirmDialog, chip, keypad, pickProduct, variantChips } from '../ui.js';

export function renderRestock(container) {
  const addBtn = btn('కొనాల్సిన వస్తువు జోడించు', { cls: 'btn-primary btn-xl', ico: 'plus', onClick: () => openRestockEditor({}) });
  const itemsHead = h('div', { class: 'items-head' });
  const itemsBox = h('div', { class: 'bill-items' });
  const summary = h('section', { class: 'bill-summary rs-summary' });

  container.append(h('div', { class: 'bill-scroll' }, h('div', { class: 'action-row' }, addBtn), itemsHead, itemsBox), summary);

  const rows = () => restock.resolveRows(restock.getItems(), products.getProduct);

  function drawItems(list) {
    clear(itemsHead); clear(itemsBox);
    if (!list.length) {
      itemsBox.append(h('div', { class: 'empty-state small' },
        h('p', { class: 'empty-title' }, 'లిస్ట్ ఖాళీగా ఉంది'),
        h('p', {}, 'అయిపోతున్న వస్తువులను పైన "జోడించు" నొక్కి నమోదు చేయండి. ఎంత చెల్లించాలో, అమ్మితే ఎంత వస్తుందో, లాభం ఎంతో ఇక్కడ కనిపిస్తుంది.')));
      return;
    }
    itemsHead.append(h('h2', {}, `కొనాల్సినవి (${list.length})`), btn('తుడిచేయి', { cls: 'btn-ghost btn-sm', ico: 'trash', onClick: onClear }));
    list.forEach((r, i) => itemsBox.append(itemCard(r, i)));
  }

  function itemCard({ item, product, line }, index) {
    const remove = iconBtn('trash', 'తొలగించు', () => removeWithUndo(item.id));
    // product deleted, or the saved size was removed: keep the row visible, let the user delete it
    if (!line) {
      return h('article', { class: 'item' },
        h('div', { class: 'item-main' },
          h('div', { class: 'item-title' }, h('span', { class: 'item-no' }, index + 1), (product && product.name) || item.name || '?'),
          h('div', { class: 'item-detail rs-bad' }, product ? 'ఈ సైజు ఇప్పుడు లేదు' : 'ఈ వస్తువు తొలగించబడింది')),
        h('div', { class: 'item-total' }, '—'), h('div', { class: 'item-actions' }, remove));
    }
    const hasCost = line.costTotal != null;
    return h('article', { class: 'item' },
      h('button', { type: 'button', class: 'item-main item-tap', onclick: () => openRestockEditor({ item }), 'aria-label': `${line.productName} మార్చండి` },
        h('div', { class: 'item-title' }, h('span', { class: 'item-no' }, index + 1), line.productName, line.variantName ? h('span', { class: 'item-variant' }, ` (${line.variantName})`) : null),
        hasCost
          ? h('div', { class: 'item-detail' }, restockDetail(line))
          : h('div', { class: 'item-detail rs-bad' }, `${qtyText(line)} · కొన్న ధర లేదు`),
        hasCost ? h('div', { class: 'rs-sub' }, `అమ్మితే ${formatMoney(line.total)} · `, h('span', { class: line.profit < 0 ? 'rs-bad' : 'rs-good' }, profitText(line.profit))) : null),
      h('div', { class: 'item-total' }, hasCost ? formatMoney(line.costTotal) : '—'),
      h('div', { class: 'item-actions' },
        hasCost ? null : iconBtn('edit', 'కొన్న ధర రాయండి', () => openProductEditor(product)),
        remove));
  }

  function drawSummary(list) {
    clear(summary);
    summary.hidden = !list.length;
    if (!list.length) return;
    const t = restockTotals(list.filter((r) => r.line).map((r) => r.line));
    const unknown = list.filter((r) => !r.line).length;
    summary.append(...[
      h('div', { class: 'rs-stats' },
        stat('ఇవ్వాల్సిన మొత్తం', formatMoney(t.pay), 'rs-pay'),
        stat('అమ్మితే వచ్చేది', formatMoney(t.worth), ''),
        stat(t.profit < 0 ? 'నష్టం' : 'లాభం', formatMoney(Math.abs(t.profit)), t.profit < 0 ? 'rs-bad' : 'rs-good')),
      t.missing ? h('div', { class: 'rs-warn' }, `⚠ ${t.missing} వస్తువులకు కొన్న ధర లేదు — వాటిని లెక్కలో చేర్చలేదు. (పెన్సిల్ నొక్కి కొన్న ధర రాయండి)`) : null,
      unknown ? h('div', { class: 'rs-warn' }, `⚠ ${unknown} వస్తువులు ఇప్పుడు లేవు — తొలగించండి.`) : null,
    ].filter(Boolean));
  }

  const redraw = () => { const list = rows(); drawItems(list); drawSummary(list); };
  const unsubList = restock.subscribe(redraw);
  const unsubProducts = products.subscribe(redraw);     // a corrected cost price updates the list at once
  redraw();
  return () => { unsubList(); unsubProducts(); };
}

/** 'లాభం ₹50' or, when the cost is above the selling price, 'నష్టం ₹20' */
const profitText = (p) => (p < 0 ? `నష్టం ${formatMoney(-p)}` : `లాభం ${formatMoney(p)}`);
const stat = (label, value, cls) => h('div', { class: 'rs-stat' }, h('div', { class: 'sum-label' }, label), h('div', { class: `rs-val ${cls}` }, value));
const iconBtn = (name, label, onClick) => h('button', { type: 'button', class: 'icon-btn', 'aria-label': label, onclick: onClick }, icon(name));

function removeWithUndo(id) {
  const removed = restock.removeItem(id);
  if (!removed) return;
  toast('లిస్ట్ నుండి తొలగించబడింది', { action: { label: 'వెనక్కి', onClick: () => restock.restoreItem(removed) } });
}

async function onClear() {
  if (await confirmDialog('కొనాల్సిన లిస్ట్‌లోని వస్తువులన్నీ తుడిచేయాలా?', { yes: 'తుడిచేయి', danger: true, title: 'లిస్ట్ తుడిచేయడం' })) restock.clearAll();
}

/** '5 కిలో', '30', '3 ప్యాకెట్లు' */
function qtyText(line) {
  if (line.kind !== 'piece') return formatQty(line.qty, line.kind);
  return `${fmtScaled(line.qty)} ${line.variantId || line.pricing === 'fixed' ? 'ప్యాకెట్లు' : 'పీస్'}`;
}

// ---- add / edit one row ---------------------------------------------------------------------
// Quantity only (kg / litre / pieces). The prices shown while choosing are COST prices.

export function openRestockEditor({ item = null }) {
  const st = { product: null, variantId: null, qtyStr: '', unit: 'kg', byBundle: false };

  const countMode = () => !!st.product && (!!st.variantId || kindOfPricing(st.product.pricing) === 'piece');
  const defaultUnit = (p) => (kindOfPricing(p.pricing) === 'weight' ? 'kg' : kindOfPricing(p.pricing) === 'volume' ? 'l' : 'pc');

  /** { size, name } while the quantity is being typed in bundles (3 బండిల్), else null (typed in single packets). */
  const bundle = () => (st.byBundle && st.product ? bundleOf(st.product, st.variantId) : null);

  function setProduct(p) {
    st.product = p;
    st.variantId = p.pricing === 'variants' && p.variants.length === 1 ? p.variants[0].id : null;
    st.unit = defaultUnit(p);
    st.qtyStr = '';
    st.byBundle = !!bundleOf(p, st.variantId);       // things bought in bundles are counted in bundles by default
  }

  if (item) {
    st.product = products.getProduct(item.productId);
    if (st.product) {
      st.variantId = item.variantId; st.unit = item.unit;
      const b = item.byBundle ? bundleOf(st.product, item.variantId) : null;
      if (b && item.qty % b.size === 0) { st.byBundle = true; st.qtyStr = fmtScaled(item.qty / b.size); }      // 3 bundles
      else st.qtyStr = kindOfPricing(st.product.pricing) === 'piece' || item.variantId ? fmtScaled(item.qty) : formatInUnit(item.qty, item.unit);
    }
  }

  const root = h('div', { class: 'editor' });
  let sheet;

  /** null (nothing typed yet) | { ok:false, error } | { ok:true, line } */
  function current() {
    if (!st.product || !st.qtyStr || st.qtyStr === '.') return null;
    let q = countMode() ? amountToBase(st.qtyStr, 'pc') : amountToBase(st.qtyStr, st.unit);
    if (!q) return null;
    const b = bundle();
    if (b) q *= b.size;                                   // bundles -> packets (milli-packets)
    return restockLine(st.product, { variantId: st.variantId, qty: q, unit: countMode() ? undefined : st.unit });
  }

  async function chooseProduct() {
    const p = await pickProduct({ title: 'ఏ వస్తువు కొనాలి?', subtitle: costRateLabel });
    if (p) { setProduct(p); draw(); }
    return p;
  }

  function draw() {
    clear(root);
    const p = st.product;
    root.append(h('button', { type: 'button', class: 'select-card', onclick: chooseProduct },
      h('span', { class: 'select-value' }, p ? p.name : (item ? `${item.name || '?'} (తొలగించబడింది)` : 'వస్తువును ఎంచుకోండి')),
      p ? h('span', { class: 'select-sub' }, p.pricing === 'variants' ? 'సైజు ఎంచుకోండి' : costRateLabel(p)) : null,
      h('span', { class: 'select-chevron' }, icon('search'))));
    if (!p) return;

    if (p.variants.length) {
      root.append(variantChips(p, st.variantId, (id) => { st.variantId = id; st.qtyStr = ''; st.unit = defaultUnit(p); st.byBundle = !!bundleOf(p, id); draw(); },
        {
          allowRate: !!rateOf(p),
          rateText: p.pricing === 'weight' ? 'కిలో లెక్క' : p.pricing === 'volume' ? 'లీటరు లెక్క' : 'ఒక్కోటి లెక్క',
          priceOf: (v) => {
            const c = costPriceOf(p, v.id), b = bundleOf(p, v.id);
            return c ? `కొన్న ధర ${formatMoney(c)}${b ? `/${b.name} (${b.size})` : ''}` : 'కొన్న ధర లేదు';
          },
        }));
    }

    const count = countMode();
    const bo = bundleOf(p, st.variantId);
    if (bo) {                                              // bought in bundles: type bundles or single packets
      root.append(h('div', { class: 'seg', role: 'tablist' },
        segBtn(`${bo.name} (${bo.size})`, st.byBundle, () => { st.byBundle = true; st.qtyStr = ''; draw(); }),
        segBtn('ఒక్కోటి', !st.byBundle, () => { st.byBundle = false; st.qtyStr = ''; draw(); })));
    }
    const kind = kindOfPricing(p.pricing);
    const units = !count && kind !== 'piece' ? (kind === 'weight' ? ['kg', 'g'] : ['l', 'ml']) : [];
    root.append(h('div', { class: 'qty-block' },
      h('div', { class: 'calc-label' }, count ? (st.byBundle && bo ? `ఎన్ని ${bo.name}?` : 'ఎన్ని కావాలి?') : 'ఎంత కావాలి?'),
      h('div', { class: 'qty-row' },
        count ? h('button', { type: 'button', class: 'step', 'aria-label': 'తగ్గించు', onclick: () => step(-1) }, icon('minus')) : null,
        h('div', { class: 'calc-value qty-value' }, st.qtyStr || '0'),
        count ? h('button', { type: 'button', class: 'step', 'aria-label': 'పెంచు', onclick: () => step(1) }, icon('plus')) : null,
        units.length ? h('div', { class: 'chips unit-chips' }, units.map((u) => chip(UNITS[u].te, st.unit === u, () => { st.unit = u; st.qtyStr = ''; draw(); }))) : null),
      h('div', { class: 'chips scroll-x quick-row' }, quickValues(count, st.unit, st.byBundle && !!bo).map(([label, value]) => chip(label, st.qtyStr === value, () => { st.qtyStr = value; draw(); }, 'chip-quick')))));

    const r = current();
    const preview = h('div', { class: `calc-result ${r && r.ok ? 'has' : ''}`, 'aria-live': 'polite' });
    if (p.pricing === 'variants' && !st.variantId) preview.append(h('div', { class: 'calc-hint' }, 'పైన సైజు ఎంచుకోండి'));
    else if (!r) preview.append(h('div', { class: 'calc-hint' }, 'కింద నంబర్లు నొక్కండి'));
    else if (!r.ok) preview.append(h('div', { class: 'calc-hint warn' }, r.error === 'integer' ? 'ఇది పూర్తి సంఖ్యలో కావాలి' : 'ఈ లెక్క చేయలేను'));
    else {
      const l = r.line;
      if (l.costTotal == null) {
        preview.append(
          h('div', { class: 'calc-hint warn' }, 'ఈ వస్తువుకు కొన్న ధర రాయలేదు'),
          h('div', { class: 'calc-detail' }, `అమ్మితే ${formatMoney(l.total)} వస్తుంది`),
          btn('కొన్న ధర రాయండి', { cls: 'btn-outline btn-sm', ico: 'edit', onClick: () => openProductEditor(p, { onSaved: (np) => { st.product = np; draw(); } }) }));
      } else {
        preview.append(
          h('div', { class: 'calc-detail' }, 'ఇవ్వాల్సింది'),
          h('div', { class: 'calc-answer' }, formatMoney(l.costTotal)),
          h('div', { class: 'calc-detail' }, restockDetail(l)),
          h('div', { class: 'calc-detail' }, `అమ్మితే ${formatMoney(l.total)} · `, h('strong', { class: l.profit < 0 ? 'rs-bad' : 'rs-good' }, profitText(l.profit))));
      }
    }
    root.append(preview, keypad((k) => { st.qtyStr = calc.pressKey({ input: st.qtyStr, mode: calc.MODES.QTY_TO_MONEY }, k).input; draw(); }));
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
    const data = { productId: st.product.id, variantId: r.line.variantId, name: st.product.name, qty: r.line.qty, unit: r.line.unit, byBundle: !!bundle() };
    if (item) restock.updateItem(item.id, data);
    else if (restock.addItem(data).merged) { sheet.close(); return toast('ఇది ఇప్పటికే లిస్ట్‌లో ఉంది — పరిమాణం కలిపాను ✔'); }
    sheet.close();
    toast(item ? 'మార్చాను ✔' : 'లిస్ట్‌కు జోడించాను ✔');
  }

  const saveBtn = btn(item ? 'సేవ్ చేయి' : 'జోడించు', { cls: 'btn-primary', ico: 'check', onClick: save });
  sheet = openSheet({
    title: item ? 'కొనాల్సిన వస్తువు మార్చండి' : 'కొనాల్సిన వస్తువు జోడించండి',
    body: root,
    footer: [btn('రద్దు', { cls: 'btn-ghost', onClick: () => sheet.close() }), saveBtn],
  });
  draw();
  if (!st.product && !item) chooseProduct().then((p) => { if (!p && !st.product) sheet.close(); });
  return sheet;
}

/** Quick-pick quantities when buying stock: bigger numbers than for a customer bill. */
function quickValues(isCount, unit, inBundles = false) {
  if (inBundles) return [1, 2, 3, 4, 5, 10].map((n) => [String(n), String(n)]);
  if (isCount) return [1, 2, 5, 6, 10, 12, 20, 30].map((n) => [String(n), String(n)]);
  if (unit === 'g' || unit === 'ml') return [100, 250, 500].map((n) => [String(n), String(n)]);
  return [['½', '0.5'], ['1', '1'], ['2', '2'], ['5', '5'], ['10', '10'], ['25', '25']];
}

function segBtn(label, active, onClick) {
  return h('button', { type: 'button', role: 'tab', 'aria-selected': String(active), class: `seg-btn ${active ? 'active' : ''}`, onclick: onClick }, label);
}
