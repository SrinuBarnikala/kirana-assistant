// products-view.js — product list + add/edit sheet. Business rules live in products.js / pricing.js.

import * as products from '../products.js';
import { h, icon, btn, clear, openSheet, confirmDialog, toast, chip, productRow } from '../ui.js';
import { parseMoney, amountToBase, formatInUnit, formatMoney, roundDiv, validBundleSize, DEFAULT_BUNDLE_NAME, UNITS } from '../pricing.js';

const TYPES = [
  { id: 'weight', title: 'కిలో లెక్క', hint: 'ఉదా: బియ్యం ₹80 / కిలో', price: 'ఒక కిలో అమ్మే ధర (₹)', cost: 'ఒక కిలో కొన్న ధర (₹)' },
  { id: 'volume', title: 'లీటరు లెక్క', hint: 'ఉదా: పాలు ₹60 / లీటరు', price: 'ఒక లీటరు అమ్మే ధర (₹)', cost: 'ఒక లీటరు కొన్న ధర (₹)' },
  { id: 'piece', title: 'ఒక్కోటి లెక్క (పీస్)', hint: 'ఉదా: గుడ్డు ₹7, సబ్బు ₹40', price: 'ఒక్క పీస్ అమ్మే ధర (₹)', cost: 'ఒక్క పీస్ కొన్న ధర (₹)' },
  { id: 'fixed', title: 'ఒకే ధర ప్యాకెట్', hint: 'ఉదా: నెయ్యి ప్యాకెట్ ₹5', price: 'ప్యాకెట్ అమ్మే ధర (₹)', cost: 'ప్యాకెట్ కొన్న ధర (₹)' },
  { id: 'variants', title: 'వేర్వేరు సైజులు, వేర్వేరు ధరలు', hint: 'ఉదా: నూనె 1 లీటరు ₹150, ½ లీటరు ₹78', price: '' },
];

export function renderProducts(container) {
  const recents = h('div', { class: 'chips scroll-x' });
  const list = h('div', { class: 'list' });
  const fab = btn('కొత్త వస్తువు', { cls: 'btn-primary fab', ico: 'plus', onClick: () => openProductEditor() });

  const render = () => {
    const all = products.getProducts();
    clear(recents); clear(list);
    const rec = products.recentProducts(all);
    if (rec.length) {
      recents.append(h('span', { class: 'chips-label' }, 'ఇటీవల:'));
      rec.forEach((p) => recents.append(chip(p.name, false, () => openProductEditor(p))));
    }
    recents.hidden = !recents.children.length;
    const shown = all;
    if (!all.length) {
      list.append(h('div', { class: 'empty-state' },
        h('div', { class: 'empty-emoji', 'aria-hidden': 'true' }, '🛒'),
        h('p', { class: 'empty-title' }, 'ఇంకా వస్తువులు లేవు'),
        h('p', {}, 'కింద ఉన్న "కొత్త వస్తువు" నొక్కి మీ షాపులోని వస్తువులను జోడించండి.')));
    } else if (!shown.length) {
      list.append(h('p', { class: 'empty' }, 'ఏ వస్తువూ దొరకలేదు'));
    }
    shown.forEach((p) => {
      const row = productRow(p, () => openProductEditor(p));
      if (!p.active) { row.classList.add('inactive'); row.append(h('span', { class: 'badge' }, 'ఆపివేసినది')); }
      list.append(row);
    });
  };

  container.append(h('div', { class: 'screen-top' }, recents), list, h('div', { class: 'fab-wrap' }, fab));
  const unsub = products.subscribe(render);
  render();
  return () => unsub();
}

// ---- editor -------------------------------------------------------------------

function blankVariant() { return { id: null, name: '', qty: '', unit: '', price: '', costPrice: '', bundleSize: '', bundleName: '' }; }

function formFromProduct(p) {
  if (!p) return { nameTe: '', nameEn: '', aliases: '', pricing: 'weight', price: '', costPrice: '', bundleSize: '', bundleName: '', active: true, variants: [] };
  return {
    nameTe: p.nameTe || (p.nameEn ? '' : p.name), nameEn: p.nameEn || '',
    aliases: (p.aliases || []).join(', '),
    pricing: p.pricing,
    price: p.pricing === 'variants' ? '' : String(p.basePrice / 100),
    costPrice: p.pricing !== 'variants' && p.costPrice ? String(p.costPrice / 100) : '',
    bundleSize: p.bundleSize ? String(p.bundleSize) : '', bundleName: p.bundleName || '',
    active: p.active,
    variants: p.variants.map((v) => ({
      id: v.id, name: v.name || '',
      qty: v.qty && v.unit ? formatInUnit(v.qty, v.unit) : '', unit: v.unit || '',
      price: String(v.price / 100),
      costPrice: v.costPrice ? String(v.costPrice / 100) : '',
      bundleSize: v.bundleSize ? String(v.bundleSize) : '', bundleName: v.bundleName || '',
    })),
  };
}

/** '' -> null (not entered); a number -> paise; anything else -> an error is added and null returned. */
function optionalMoney(text, label, errors) {
  if (!(text || '').trim()) return null;
  const m = parseMoney(text);
  if (m == null || m <= 0) { errors.push(`${label} సరిగ్గా రాయండి (ఉదా: 135 లేదా 37.50), లేదా ఖాళీగా వదలండి`); return null; }
  return m;
}

/** '' -> null; whole number 2…1000 -> number; anything else adds an error. */
function optionalBundle(text, label, errors) {
  const t = String(text || '').trim();
  if (!t) return null;
  const n = /^\d+$/.test(t) ? Number(t) : NaN;
  if (!validBundleSize(n)) { errors.push(`${label}: 2 లేదా అంతకంటే ఎక్కువ పూర్తి సంఖ్య రాయండి, లేదా ఖాళీగా వదలండి`); return null; }
  return n;
}
const bundleNumber = (text) => { const t = String(text || '').trim(); const n = /^\d+$/.test(t) ? Number(t) : NaN; return validBundleSize(n) ? n : null; };

export function openProductEditor(existing = null, { onSaved, prefill = '' } = {}) {
  const form = formFromProduct(existing);
  if (!existing && prefill) form.nameTe = prefill;
  let showVariants = form.variants.length > 0 || form.pricing === 'variants';
  const errorBox = h('div', { class: 'error-box', role: 'alert', hidden: true });
  const body = h('div', { class: 'form' });

  const field = (label, input, hint) => h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input, hint ? h('span', { class: 'field-hint' }, hint) : null);
  const bind = (key, input) => { input.addEventListener('input', () => { form[key] = input.value; }); return input; };

  function renderForm() {
    clear(body);
    const type = TYPES.find((t) => t.id === form.pricing);
    body.append(
      field('వస్తువు పేరు (తెలుగులో)', bind('nameTe', h('input', { class: 'input', type: 'text', lang: 'te', value: form.nameTe, placeholder: 'ఉదా: కందిపప్పు', autocomplete: 'off' }))),
      field('ఇంగ్లీష్ పేరు (ఉంటే)', bind('nameEn', h('input', { class: 'input', type: 'text', lang: 'en', value: form.nameEn, placeholder: 'ఉదా: Toor dal', autocomplete: 'off' }))),
      field('మాట్లాడేటప్పుడు వాడే ఇతర పేర్లు', bind('aliases', h('input', { class: 'input', type: 'text', value: form.aliases, placeholder: 'ఉదా: కంది పప్పు, dal', autocomplete: 'off' })), 'కామా (,) తో వేరు చేయండి. వాయిస్ బిల్లులో ఇవి గుర్తుపట్టడానికి ఉపయోగపడతాయి.'),
      h('div', { class: 'field' },
        h('span', { class: 'field-label' }, 'ఈ వస్తువును ఎలా అమ్ముతారు?'),
        h('div', { class: 'type-list' }, TYPES.map((t) => h('button', {
          type: 'button', class: `type-card ${form.pricing === t.id ? 'active' : ''}`, 'aria-pressed': String(form.pricing === t.id),
          onclick: () => { form.pricing = t.id; if (t.id === 'variants') showVariants = true; if (!form.variants.length && t.id === 'variants') form.variants.push(blankVariant()); renderForm(); },
        }, h('span', { class: 'type-title' }, t.title), h('span', { class: 'type-hint' }, t.hint))))),
    );
    if (form.pricing !== 'variants') {
      const counted = form.pricing === 'piece' || form.pricing === 'fixed';       // only counted items come in bundles
      const priceInput = bind('price', h('input', { class: 'input big-input', type: 'text', inputmode: 'decimal', value: form.price, placeholder: '0', autocomplete: 'off' }));
      body.append(field(type.price, priceInput, 'కస్టమర్‌కు అమ్మే ధర. బిల్లు, లెక్కలు దీనితోనే.'));

      const costLabel = h('span', { class: 'field-label' });
      const costHint = h('span', { class: 'field-hint' });
      // the cost field follows the bundle fields: "ఒక బండిల్ కొన్న ధర" when a bundle size is typed, and shows the per-packet cost
      const refreshCost = () => {
        const n = counted ? bundleNumber(form.bundleSize) : null;
        costLabel.textContent = n ? `ఒక ${(form.bundleName || '').trim() || DEFAULT_BUNDLE_NAME} కొన్న ధర (₹) — ఐచ్ఛికం` : `${type.cost} — ఐచ్ఛికం`;
        const cost = parseMoney(form.costPrice), sell = parseMoney(form.price);
        if (n && cost) {
          const per = roundDiv(cost, n);
          costHint.textContent = `అంటే ఒక్కోటికి దాదాపు ${formatMoney(per)}` + (sell ? ` · అమ్మితే ఒక్కోటికి లాభం దాదాపు ${formatMoney(sell - per)}` : '') + '. లెక్కలో పైసా తేడా రాదు.';
        } else {
          costHint.textContent = 'మీరు హోల్‌సేల్‌లో కొనే ధర. "కొనుగోలు" లిస్ట్‌లో మాత్రమే వాడతారు; బిల్లులో కనిపించదు.';
        }
      };
      if (counted) {
        const sizeInput = bind('bundleSize', h('input', { class: 'input', type: 'text', inputmode: 'numeric', value: form.bundleSize, placeholder: 'ఉదా: 12', autocomplete: 'off' }));
        const nameInput = bind('bundleName', h('input', { class: 'input', type: 'text', value: form.bundleName, placeholder: 'బండిల్ / బాక్స్ / ట్రే', autocomplete: 'off' }));
        sizeInput.addEventListener('input', refreshCost); nameInput.addEventListener('input', refreshCost);
        body.append(h('div', { class: 'field' },
          h('span', { class: 'field-label' }, 'బండిల్‌లో కొంటారా? — ఐచ్ఛికం'),
          h('div', { class: 'grid2' }, field('ఒక బండిల్‌లో ఎన్ని?', sizeInput), field('బండిల్ పేరు', nameInput)),
          h('span', { class: 'field-hint' }, 'ఉదా: సర్ఫ్ బండిల్‌లో 12, పాల బాక్స్‌లో 22. రాస్తే, కింద "కొన్న ధర" ఒక బండిల్ ధరగా తీసుకుంటారు. అమ్మే ధర మాత్రం ఒక్కోటికే.')));
      }
      const costInput = bind('costPrice', h('input', { class: 'input big-input', type: 'text', inputmode: 'decimal', value: form.costPrice, placeholder: '0', autocomplete: 'off' }));
      costInput.addEventListener('input', refreshCost);
      priceInput.addEventListener('input', refreshCost);
      body.append(h('label', { class: 'field' }, costLabel, costInput, costHint));
      refreshCost();
    }
    // variants
    if (form.pricing === 'variants' || showVariants) {
      body.append(h('div', { class: 'field' },
        h('span', { class: 'field-label' }, form.pricing === 'variants' ? 'సైజులు / ప్యాకెట్లు' : 'ప్రత్యేక సైజులు / ప్యాకెట్లు (ఐచ్ఛికం)'),
        h('span', { class: 'field-hint' }, 'ప్రతి సైజుకు దాని స్వంత ధర రాయండి. ధర లెక్క వేసి మార్చదు.'),
        ...form.variants.map((v, i) => variantCard(v, i)),
        btn('సైజు జోడించు', { cls: 'btn-outline', ico: 'plus', onClick: () => { form.variants.push(blankVariant()); renderForm(); } })));
    } else {
      body.append(btn('ప్రత్యేక సైజులు/ప్యాకెట్లు జోడించు', { cls: 'btn-outline', ico: 'plus', onClick: () => { showVariants = true; form.variants.push(blankVariant()); renderForm(); } }));
    }
    body.append(
      h('label', { class: 'switch-row' },
        h('input', { type: 'checkbox', checked: form.active, onchange: (e) => { form.active = e.target.checked; } }),
        h('span', {}, 'అమ్మకానికి ఉంది'),
        h('span', { class: 'field-hint' }, 'ఆపేస్తే బిల్లులో, లెక్కల్లో కనిపించదు')),
    );
    if (existing) body.append(btn('ఈ వస్తువును తొలగించు', { cls: 'btn-danger-outline', ico: 'trash', onClick: onDelete }));
  }

  function variantCard(v, i) {
    const unitSel = h('select', { class: 'input', 'aria-label': 'యూనిట్', onchange: (e) => { v.unit = e.target.value; } },
      h('option', { value: '' }, '— లేదు —'),
      ['g', 'kg', 'ml', 'l'].map((u) => h('option', { value: u, selected: v.unit === u }, UNITS[u].te)));
    return h('div', { class: 'variant-card' },
      h('div', { class: 'variant-head' }, h('strong', {}, `సైజు ${i + 1}`),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'ఈ సైజు తొలగించు', onclick: () => { form.variants.splice(i, 1); renderForm(); } }, icon('trash'))),
      h('div', { class: 'grid2' },
        field('అమ్మే ధర (₹)', bind2(v, 'price', h('input', { class: 'input', type: 'text', inputmode: 'decimal', value: v.price, placeholder: '0' }))),
        field('పరిమాణం (ఐచ్ఛికం)', bind2(v, 'qty', h('input', { class: 'input', type: 'text', inputmode: 'decimal', value: v.qty, placeholder: 'ఉదా: 500' })))),
      h('div', { class: 'grid2' },
        field('యూనిట్', unitSel),
        field('పేరు (ఐచ్ఛికం)', bind2(v, 'name', h('input', { class: 'input', type: 'text', value: v.name, placeholder: 'ఉదా: చిన్న ప్యాకెట్' })))),
      h('div', { class: 'grid2' },
        field('బండిల్‌లో ఎన్ని? (ఐచ్ఛికం)', bind2(v, 'bundleSize', h('input', { class: 'input', type: 'text', inputmode: 'numeric', value: v.bundleSize || '', placeholder: 'ఉదా: 12' }))),
        field('బండిల్ పేరు', bind2(v, 'bundleName', h('input', { class: 'input', type: 'text', value: v.bundleName || '', placeholder: 'బండిల్ / బాక్స్' })))),
      field('కొన్న ధర (₹) — ఐచ్ఛికం', bind2(v, 'costPrice', h('input', { class: 'input', type: 'text', inputmode: 'decimal', value: v.costPrice || '', placeholder: '0' })), '"కొనుగోలు" లిస్ట్‌లో మాత్రమే వాడతారు. బండిల్ సంఖ్య రాస్తే ఇది ఒక బండిల్ ధర.'));
  }
  const bind2 = (obj, key, input) => { input.addEventListener('input', () => { obj[key] = input.value; }); return input; };

  function showErrors(list) {
    errorBox.hidden = false;
    clear(errorBox).append(...list.map((e) => h('div', {}, '• ' + e)));
    errorBox.scrollIntoView({ block: 'nearest' });
  }

  async function onSave() {
    const errors = [];
    let price = null, costPrice = null, bundleSize = null;
    let lossy = false;                       // cost price higher than the selling price: probably a typo
    if (form.pricing !== 'variants') {
      price = parseMoney(form.price);
      if (price == null || price <= 0) errors.push('అమ్మే ధర సరిగ్గా రాయండి (ఉదా: 160 లేదా 37.50)');
      costPrice = optionalMoney(form.costPrice, 'కొన్న ధర', errors);
      if (form.pricing === 'piece' || form.pricing === 'fixed') bundleSize = optionalBundle(form.bundleSize, 'బండిల్ సంఖ్య', errors);
      if (costPrice && price && costPrice > price * (bundleSize || 1)) lossy = true;     // a bundle costs `size` packets' selling price
    }
    const variants = [];
    form.variants.forEach((v, i) => {
      const vp = parseMoney(v.price);
      if (vp == null || vp <= 0) { errors.push(`సైజు ${i + 1}: ధర రాయండి`); return; }
      let qty = 0;
      if ((v.qty || '').trim()) {
        if (!v.unit) { errors.push(`సైజు ${i + 1}: పరిమాణానికి యూనిట్ ఎంచుకోండి`); return; }
        qty = amountToBase(v.qty.trim(), v.unit);
        if (qty == null || qty <= 0) { errors.push(`సైజు ${i + 1}: పరిమాణం సరిగా లేదు`); return; }
      }
      const vc = optionalMoney(v.costPrice, `సైజు ${i + 1}: కొన్న ధర`, errors);
      const vb = optionalBundle(v.bundleSize, `సైజు ${i + 1}: బండిల్ సంఖ్య`, errors);
      if (vc && vc > vp * (vb || 1)) lossy = true;
      variants.push({ id: v.id, name: v.name, qty, unit: qty ? v.unit : '', price: vp, costPrice: vc, bundleSize: vb, bundleName: v.bundleName });
    });
    if (!form.nameTe.trim() && !form.nameEn.trim()) errors.push('వస్తువు పేరు రాయండి');
    if (form.pricing === 'variants' && !variants.length) errors.push('కనీసం ఒక సైజు జోడించండి');
    if (errors.length) return showErrors(errors);
    if (lossy && !(await confirmDialog('కొన్న ధర అమ్మే ధర కంటే ఎక్కువగా ఉంది. అంటే నష్టం వస్తుంది. ఇలాగే సేవ్ చేయాలా?', { yes: 'అవును, సేవ్ చేయి', no: 'సరిచేస్తా', title: 'ధరలు చూడండి' }))) return;

    const input = { ...form, price, costPrice, bundleSize, variants };
    const r = existing ? await products.updateProduct(existing.id, input) : await products.createProduct(input);
    if (!r.ok) return showErrors(r.errors);
    sheet.close();
    toast(existing ? 'మార్పులు సేవ్ అయ్యాయి ✔' : 'వస్తువు జోడించబడింది ✔');
    if (onSaved) onSaved(r.product);
  }

  async function onDelete() {
    const ok = await confirmDialog(`"${existing.name}" ను పూర్తిగా తొలగించాలా? ఇది తిరిగి రాదు.`, { yes: 'తొలగించు', no: 'వద్దు', danger: true, title: 'వస్తువు తొలగింపు' });
    if (!ok) return;
    await products.deleteProduct(existing.id);
    sheet.close();
    toast('వస్తువు తొలగించబడింది');
  }

  const sheet = openSheet({
    title: existing ? 'వస్తువు మార్చండి' : 'కొత్త వస్తువు',
    body: [errorBox, body],
    footer: [btn('రద్దు', { cls: 'btn-ghost', onClick: () => sheet.close() }), btn('సేవ్ చేయి', { cls: 'btn-primary', ico: 'check', onClick: onSave })],
  });
  renderForm();
  return sheet;
}
