// pricing.js — ALL money/quantity arithmetic lives here. No DOM, no storage.
//
// Representation (everything is an integer, so there are no floating point errors):
//   money     : paise            (₹1 = 100)
//   quantity  : "base units"     weight = milligrams, volume = micro-litres (1/1000 ml),
//                                piece  = milli-pieces (1 piece = 1000)
// A product's rate is `basePrice` paise per `baseQty` base units
// (₹160/kg => basePrice 16000, baseQty 1_000_000 mg).

export const UNITS = {
  g:  { kind: 'weight', mult: 1000,    te: 'గ్రాములు', short: 'గ్రా' },
  kg: { kind: 'weight', mult: 1000000, te: 'కిలో',     short: 'కిలో' },
  ml: { kind: 'volume', mult: 1000,    te: 'మి.లీ.',   short: 'మి.లీ.' },
  l:  { kind: 'volume', mult: 1000000, te: 'లీటరు',    short: 'లీటరు' },
  pc: { kind: 'piece',  mult: 1000,    te: 'పీస్',     short: 'పీస్' },
};

export const KIND_UNITS = { weight: ['kg', 'g'], volume: ['l', 'ml'], piece: ['pc'] };
export const PRICING_TYPES = ['weight', 'volume', 'piece', 'fixed', 'variants'];

/** measurement family used for quantities of a pricing type */
export function kindOfPricing(pricing) {
  return pricing === 'weight' ? 'weight' : pricing === 'volume' ? 'volume' : 'piece';
}

export function baseUnitFor(pricing) {
  return pricing === 'weight' ? 'kg' : pricing === 'volume' ? 'l' : 'pc';
}

// ---- integer helpers -------------------------------------------------------

/** round(n / d) for non-negative integers, half rounds up, exact (BigInt). */
export function roundDiv(n, d) {
  const N = BigInt(Math.round(n)), D = BigInt(Math.round(d));
  if (D === 0n) throw new RangeError('division by zero');
  return Number((2n * N + D) / (2n * D));
}

/** Parse "12", "12.5", "౧౨.౫" (up to `decimals` places) into an integer scaled by 10^decimals. null if invalid. */
export function parseScaled(str, decimals) {
  if (str == null) return null;
  const s = String(str).trim().replace(/[౦-౯]/g, (c) => '౦౧౨౩౪౫౬౭౮౯'.indexOf(c)).replace(',', '.');
  if (!/^\d*\.?\d*$/.test(s) || s === '' || s === '.') return null;
  const [whole = '0', frac = ''] = s.split('.');
  if (frac.length > decimals) return null;
  return Number(whole || '0') * 10 ** decimals + Number(frac.padEnd(decimals, '0') || '0');
}

/** "37.5" -> 3750 paise */
export const parseMoney = (str) => parseScaled(str, 2);

/** "0.25" (in `unit`) -> base units */
export function amountToBase(str, unit) {
  const scaled = parseScaled(str, 3);           // thousandths of the unit
  if (scaled == null) return null;
  return scaled * (UNITS[unit].mult / 1000);
}

// ---- formatting ------------------------------------------------------------

function trimZeros(s) { return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s; }

/** integer scaled by 1000 -> "187.5" */
export function fmtScaled(n) {
  const whole = Math.floor(n / 1000), frac = n % 1000;
  return trimZeros(`${whole}.${String(frac).padStart(3, '0')}`);
}

export function formatMoney(paise) {
  const neg = paise < 0; const p = Math.abs(paise);
  const rupees = Math.floor(p / 100), rem = p % 100;
  let s = rupees.toLocaleString('en-IN');
  if (rem) s += '.' + String(rem).padStart(2, '0');
  return (neg ? '-' : '') + '₹' + s;
}

/** base units -> "250 గ్రాములు", "1 కిలో 250 గ్రాములు", "500 మి.లీ.", "3" */
export function formatQty(base, kind) {
  if (kind === 'piece') return fmtScaled(base);
  const big = kind === 'weight' ? 'kg' : 'l', small = kind === 'weight' ? 'g' : 'ml';
  const bigMult = UNITS[big].mult;
  const bigCount = Math.floor(base / bigMult);
  const rest = base - bigCount * bigMult;
  const smallStr = fmtScaled(Math.round(rest / (UNITS[small].mult / 1000)));
  if (bigCount === 0) return `${smallStr} ${UNITS[small].te}`;
  if (rest === 0) return `${bigCount} ${UNITS[big].te}`;
  return `${bigCount} ${UNITS[big].te} ${smallStr} ${UNITS[small].te}`;
}

/** base units shown in a chosen unit: 250000 kg-unit => "0.25" */
export function formatInUnit(base, unit) {
  return fmtScaled(roundDiv(base * 1000, UNITS[unit].mult));
}

export function bestUnit(base, kind) {
  if (kind === 'piece') return 'pc';
  const big = kind === 'weight' ? 'kg' : 'l', small = kind === 'weight' ? 'g' : 'ml';
  return base >= UNITS[big].mult ? big : small;
}

// ---- products' rates -------------------------------------------------------

/** { price, per } for products sold by rate, null for pure-variant products. */
export function rateOf(product) {
  if (!product || product.pricing === 'variants') return null;
  return { price: product.basePrice, per: product.baseQty };
}

export function findVariant(product, variantId) {
  return (product.variants || []).find((v) => v.id === variantId) || null;
}

/** "₹160/కిలో", "₹7/పీస్", "₹5" */
export function rateLabel(product) {
  const r = rateOf(product);
  if (!r) return '';
  if (product.pricing === 'weight') return `${formatMoney(r.price)}/${UNITS.kg.te}`;
  if (product.pricing === 'volume') return `${formatMoney(r.price)}/${UNITS.l.te}`;
  if (product.pricing === 'piece') return `${formatMoney(r.price)}/${UNITS.pc.te}`;
  return formatMoney(r.price);
}

export function variantLabel(v) {
  if (v.name) return v.name;
  if (v.qty && v.unit) return `${fmtScaled(roundDiv(v.qty * 1000, UNITS[v.unit].mult))} ${UNITS[v.unit].te}`;
  return `${formatMoney(v.price)} ప్యాకెట్`;
}

// ---- calculator (both directions) -----------------------------------------

/**
 * Rupees -> quantity.
 * Returns { type:'quantity', base, kind } for rate products,
 *         { type:'count', count, leftover } for pieces / packets / variants.
 */
export function moneyToQuantity(product, moneyPaise, variantId = null) {
  const v = variantId ? findVariant(product, variantId) : null;
  if (v) return countResult(moneyPaise, v.price);
  const r = rateOf(product);
  if (!r) return null;
  if (product.pricing === 'weight' || product.pricing === 'volume') {
    if (r.price <= 0) return null;
    const exact = roundDiv(moneyPaise * r.per, r.price);
    const base = roundDiv(exact, 100) * 100;                 // nearest 0.1 g / 0.1 ml
    return { type: 'quantity', base, kind: kindOfPricing(product.pricing) };
  }
  return countResult(moneyPaise, r.price);
}

function countResult(moneyPaise, price) {
  if (price <= 0) return null;
  const count = Math.floor(moneyPaise / price);
  return { type: 'count', count, leftover: moneyPaise - count * price };
}

/** Quantity (base units; counts are milli-pieces) -> rupees. Returns paise or null. */
export function quantityToMoney(product, base, variantId = null) {
  const v = variantId ? findVariant(product, variantId) : null;
  if (v) return roundDiv(v.price * base, 1000);
  const r = rateOf(product);
  if (!r) return null;
  return roundDiv(r.price * base, r.per);
}

// ---- bill lines ------------------------------------------------------------

/**
 * Price one bill line from the REGISTERED product data (never from speech).
 * sel = { variantId?: string|null, qty: base units (counts: milli-pieces), unit?: 'g'|'kg'|... }
 * Returns { ok:true, line } or { ok:false, error }.
 */
export function buildLine(product, sel) {
  if (!product) return { ok: false, error: 'product' };
  const qty = sel.qty;
  if (!Number.isInteger(qty) || qty <= 0) return { ok: false, error: 'qty' };
  const variant = sel.variantId ? findVariant(product, sel.variantId) : null;
  if (sel.variantId && !variant) return { ok: false, error: 'variant' };

  let kind, unit, unitPrice, per, total;
  if (variant) {
    kind = 'piece'; unit = 'pc'; unitPrice = variant.price; per = 1000;
    if (qty % 1000 !== 0) return { ok: false, error: 'integer' };
    total = roundDiv(variant.price * qty, 1000);
  } else {
    const r = rateOf(product);
    if (!r) return { ok: false, error: 'variant' };         // variant-only product needs a variant
    kind = kindOfPricing(product.pricing);
    unit = sel.unit && UNITS[sel.unit] && UNITS[sel.unit].kind === kind ? sel.unit : bestUnit(qty, kind);
    if (sel.unit && UNITS[sel.unit] && UNITS[sel.unit].kind !== kind) return { ok: false, error: 'unit' };
    if (product.pricing === 'fixed' && qty % 1000 !== 0) return { ok: false, error: 'integer' };
    unitPrice = r.price; per = r.per;
    total = roundDiv(r.price * qty, r.per);
  }
  return {
    ok: true,
    line: {
      productId: product.id,
      productName: product.name,
      variantId: variant ? variant.id : null,
      variantName: variant ? variantLabel(variant) : '',
      pricing: product.pricing,
      kind, unit, qty, unitPrice, per, total,
    },
  };
}

/**
 * "₹40 worth of this item": a bill line whose TOTAL is exactly the rupees asked for
 * (the quantity is rounded to 0.1 g / 0.1 ml, so quantity × rate may differ by a paisa).
 * Counted items / packets: whole pieces only; the rupees that do not buy another piece are `leftover`.
 * Returns { ok:true, line, leftover } or { ok:false, error:'small'|'variant'|... }
 */
export function lineForMoney(product, moneyPaise, variantId = null) {
  if (!Number.isInteger(moneyPaise) || moneyPaise <= 0) return { ok: false, error: 'qty' };
  const q = moneyToQuantity(product, moneyPaise, variantId);
  if (!q) return { ok: false, error: 'variant' };
  if (q.type === 'quantity') {
    if (q.base <= 0) return { ok: false, error: 'small' };
    const r = buildLine(product, { qty: q.base, unit: q.kind === 'weight' ? 'g' : 'ml' });
    if (!r.ok) return r;
    r.line.total = moneyPaise;
    return { ok: true, line: r.line, leftover: 0 };
  }
  if (q.count <= 0) return { ok: false, error: 'small' };
  const r = buildLine(product, { variantId, qty: q.count * 1000 });
  return r.ok ? { ok: true, line: r.line, leftover: q.leftover } : r;
}

/** Human readable rate/qty explanation, e.g. "3 × ₹7", "500 గ్రాములు @ ₹80/కిలో" */
export function lineDetail(line) {
  if (line.kind === 'piece') return `${fmtScaled(line.qty)} × ${formatMoney(line.unitPrice)}`;
  const per = line.kind === 'weight' ? UNITS.kg.te : UNITS.l.te;
  return `${formatQty(line.qty, line.kind)} @ ${formatMoney(line.unitPrice)}/${per}`;
}

export function billTotal(lines) {
  return lines.reduce((s, l) => s + l.total, 0);
}

// ---- restock list (items to BUY): cost price in, selling price for comparison ------------------
//
// Two prices per product, never mixed up:
//   selling price (basePrice / variant.price)  -> customer bills, calculator, list bill
//   cost price    (costPrice / variant.costPrice) -> ONLY the restock list below
// costPrice is optional; it has the same unit as the selling price (₹ per kg, per piece, per packet) —
// EXCEPT when a BUNDLE is registered (surf ×12, milk box ×22): then costPrice is the price of ONE BUNDLE.
// The bundle price is stored as typed (₹1300 for 12), never divided into a per-packet price, so no
// paisa is lost to rounding. Only counted things (piece / fixed products and their sizes) can be bundled.
export const DEFAULT_BUNDLE_NAME = 'బండిల్';
export const MAX_BUNDLE = 1000;
export const validBundleSize = (n) => Number.isInteger(n) && n >= 2 && n <= MAX_BUNDLE;

/** { size, name } when this product / size is bought in bundles, else null. */
export function bundleOf(product, variantId = null) {
  if (!product) return null;
  const v = variantId ? findVariant(product, variantId) : null;
  const src = v || (product.pricing === 'piece' || product.pricing === 'fixed' ? product : null);
  if (!src || !validBundleSize(src.bundleSize)) return null;
  return { size: src.bundleSize, name: String(src.bundleName || '').trim() || DEFAULT_BUNDLE_NAME };
}

/** Cost price (paise) of a product / variant, or null when the shopkeeper has not entered one. */
export function costPriceOf(product, variantId = null) {
  if (!product) return null;
  const v = variantId ? findVariant(product, variantId) : null;
  const c = v ? v.costPrice : product.costPrice;
  return Number.isInteger(c) && c > 0 ? c : null;
}

/** "కొన్న ధర ₹135/కిలో" style label for the product picker of the restock list. */
export function costRateLabel(product) {
  if (!product) return '';
  if (product.pricing === 'variants') {
    const have = product.variants.filter((v) => costPriceOf(product, v.id)).length;
    return have === product.variants.length ? `${have} సైజుల కొన్న ధరలు ఉన్నాయి` : `${product.variants.length - have} సైజులకు కొన్న ధర లేదు`;
  }
  const c = costPriceOf(product);
  if (!c) return 'కొన్న ధర లేదు';
  const b = bundleOf(product);
  if (b) return `కొన్న ధర ${formatMoney(c)}/${b.name} (${b.size})`;
  const unit = product.pricing === 'weight' ? `/${UNITS.kg.te}` : product.pricing === 'volume' ? `/${UNITS.l.te}` : product.pricing === 'piece' ? `/${UNITS.pc.te}` : '';
  return `కొన్న ధర ${formatMoney(c)}${unit}`;
}

/**
 * One restock line. The quantity is priced twice from the REGISTERED product:
 *   total      = at the SELLING price (what the stock is worth to the shop)
 *   costTotal  = at the COST price    (what the shopkeeper has to pay)
 *   profit     = total - costTotal    (null when no cost price is registered)
 * Same input as buildLine; returns { ok:true, line } or { ok:false, error }.
 */
export function restockLine(product, sel) {
  const r = buildLine(product, sel);
  if (!r.ok) return r;
  const cost = costPriceOf(product, r.line.variantId);
  const bundle = bundleOf(product, r.line.variantId);
  if (bundle && r.line.qty % 1000 !== 0) return { ok: false, error: 'integer' };     // whole packets only
  // costUnitPrice = the cost price as registered: per packet/kg/…, or per BUNDLE when costBundleSize is set
  const line = { ...r.line, costUnitPrice: cost, costBundleSize: bundle ? bundle.size : null, costBundleName: bundle ? bundle.name : null, costTotal: null, profit: null };
  if (cost) {
    line.costTotal = roundDiv(cost * line.qty, bundle ? bundle.size * 1000 : line.per);   // exact for whole bundles
    line.profit = line.total - line.costTotal;
  }
  return { ok: true, line };
}

/** How the cost was worked out: "5 కిలో @ ₹135/కిలో", "3 పీస్ × ₹36", "3 బండిల్ × ₹1,300 = 36 ప్యాకెట్లు". */
export function restockDetail(line) {
  if (!line.costBundleSize) return lineDetail({ ...line, unitPrice: line.costUnitPrice });
  const size = line.costBundleSize, units = line.qty / 1000;
  const bundles = Math.floor(units / size), loose = units - bundles * size;
  const noun = 'ప్యాకెట్లు';                       // things bought in bundles are packets
  const parts = [];
  if (bundles) parts.push(`${bundles} ${line.costBundleName} × ${formatMoney(line.costUnitPrice)}`);
  if (loose) parts.push(`${loose} ${bundles ? 'వేరుగా' : 'ఒక్కోటి'}`);
  return `${parts.join(' + ')}${bundles && !loose ? '' : ` (${line.costBundleName}‌లో ${size})`} = ${units} ${noun}`;
}

/**
 * Totals of a restock list. Lines WITHOUT a cost price are left out of all three sums
 * (so that worth − pay = profit always holds) and are counted in `missing` instead.
 */
export function restockTotals(lines) {
  let pay = 0, worth = 0, missing = 0;
  for (const l of lines) {
    if (l.costTotal == null) { missing += 1; continue; }
    pay += l.costTotal; worth += l.total;
  }
  return { pay, worth, profit: worth - pay, missing, counted: lines.length - missing };
}

// ---- payment ---------------------------------------------------------------

/**
 * Deterministic payment status.
 *   received >= total  => { status:'change', change, due:0 }   (change 0 when exact)
 *   received <  total  => { status:'short',  change:0, due }
 */
export function settle(totalPaise, receivedPaise) {
  const received = receivedPaise == null ? 0 : receivedPaise;
  if (received >= totalPaise) {
    return { status: received === totalPaise ? 'exact' : 'change', change: received - totalPaise, due: 0 };
  }
  return { status: 'short', change: 0, due: totalPaise - received };
}
