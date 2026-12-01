// ui.js — reusable UI building blocks: DOM helper, sheets (full-screen panels), dialogs,
// toasts, keypad, product picker. No business logic here.

import { ICONS } from './icons.js';
import * as products from './products.js';
import { rateLabel, variantLabel, formatMoney } from './pricing.js';

/** Hyperscript-style element builder. Text is always inserted as text (never as HTML). */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k in el && k !== 'list' && k !== 'style') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
}

export function icon(name) {
  const s = document.createElement('span');
  s.className = 'ico';
  s.innerHTML = ICONS[name] || '';            // trusted, static SVG from icons.js
  return s;
}

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

export function btn(label, { cls = '', ico, onClick, disabled, type = 'button' } = {}) {
  return h('button', { class: `btn ${cls}`, type, onclick: onClick, disabled }, ico ? icon(ico) : null, label ? h('span', {}, label) : null);
}

// ---- toasts ------------------------------------------------------------------

let toastTimer;
export function toast(message, { action, ms = 3500, kind = '' } = {}) {
  const host = document.getElementById('toast-host');
  clear(host);
  const t = h('div', { class: `toast ${kind}`, role: 'status' },
    h('span', {}, message),
    action ? h('button', { class: 'toast-action', onclick: () => { clearTimeout(toastTimer); clear(host); action.onClick(); } }, action.label) : null);
  host.append(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => clear(host), action ? Math.max(ms, 6000) : ms);
}

// ---- sheets (full-height bottom panels; Android Back button closes them) --------

const stack = [];
let backPending = false;

window.addEventListener('popstate', () => {
  if (backPending) {                       // our own history.back() finished
    backPending = false;
    if (stack.length) history.pushState({ sheet: true }, '');
    return;
  }
  const top = stack[stack.length - 1];     // user pressed Back
  if (top) {
    destroy(top);
    if (stack.length) history.pushState({ sheet: true }, '');
  }
});

function destroy(s) {
  const i = stack.indexOf(s);
  if (i < 0) return;
  stack.splice(i, 1);
  s.root.remove();
  if (s.onClose) s.onClose();
}

/**
 * openSheet({ title, body, footer, onClose, tall })
 * Returns { close, body, footer, root }.
 */
export function openSheet({ title, body, footer, onClose, tone = '' }) {
  const s = { onClose };
  const closeBtn = h('button', { class: 'icon-btn', 'aria-label': 'మూసివేయి', onclick: () => api.close() }, icon('close'));
  s.root = h('div', { class: `sheet-backdrop ${tone}` },
    h('section', { class: 'sheet', role: 'dialog', 'aria-label': title },
      h('header', { class: 'sheet-head' }, h('h2', {}, title), closeBtn),
      h('div', { class: 'sheet-body' }, body),
      footer ? h('footer', { class: 'sheet-foot' }, footer) : null));
  document.body.append(s.root);
  if (!stack.length && !backPending) history.pushState({ sheet: true }, '');
  stack.push(s);
  const api = {
    root: s.root,
    body: s.root.querySelector('.sheet-body'),
    footer: s.root.querySelector('.sheet-foot'),
    close() {
      if (!stack.includes(s)) return;
      destroy(s);
      if (!stack.length) { backPending = true; history.back(); }
    },
  };
  return api;
}

/** Yes/No dialog. Resolves true/false. */
export function confirmDialog(message, { yes = 'అవును', no = 'వద్దు', danger = false, title = 'నిర్ధారించండి' } = {}) {
  return new Promise((resolve) => {
    const backdrop = h('div', { class: 'dialog-backdrop' });
    const done = (v) => { backdrop.remove(); resolve(v); };
    backdrop.append(h('div', { class: 'dialog', role: 'alertdialog' },
      h('h3', {}, title),
      h('p', {}, message),
      h('div', { class: 'dialog-actions' },
        btn(no, { cls: 'btn-ghost', onClick: () => done(false) }),
        btn(yes, { cls: danger ? 'btn-danger' : 'btn-primary', onClick: () => done(true) }))));
    document.body.append(backdrop);
  });
}

export function infoDialog(message, { title = 'గమనిక', ok = 'సరే' } = {}) {
  return new Promise((resolve) => {
    const backdrop = h('div', { class: 'dialog-backdrop' });
    backdrop.append(h('div', { class: 'dialog', role: 'alertdialog' },
      h('h3', {}, title), h('p', {}, message),
      h('div', { class: 'dialog-actions' }, btn(ok, { cls: 'btn-primary', onClick: () => { backdrop.remove(); resolve(); } }))));
    document.body.append(backdrop);
  });
}

// ---- numeric keypad ------------------------------------------------------------

export function keypad(onKey) {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back'];
  return h('div', { class: 'keypad' },
    keys.map((k) => h('button', {
      type: 'button', class: `key ${k === 'back' ? 'key-back' : ''}`, 'aria-label': k === 'back' ? 'చివరి అంకె తీసివేయి' : k,
      onclick: () => onKey(k),
      // hold backspace to clear
      onpointerdown: k === 'back' ? (e) => { e.currentTarget._t = setTimeout(() => { e.currentTarget._long = true; onKey('clear'); }, 600); } : null,
      onpointerup: k === 'back' ? (e) => clearTimeout(e.currentTarget._t) : null,
    }, k === 'back' ? icon('backspace') : k)));
}

// ---- product picker -------------------------------------------------------------

export function productSubtitle(p) {
  if (p.pricing === 'variants') return `${p.variants.length} సైజులు`;
  const extra = p.variants.length ? ` · ${p.variants.length} సైజులు` : '';
  return rateLabel(p) + extra;
}

export function productRow(p, onClick, sub = null) {
  return h('button', { type: 'button', class: 'row', onclick: onClick },
    h('span', { class: 'row-main' },
      h('span', { class: 'row-title' }, p.name),
      p.nameEn && p.nameEn !== p.name ? h('span', { class: 'row-sub' }, p.nameEn) : null),
    h('span', { class: 'row-price' }, sub != null ? sub : productSubtitle(p)));
}

/**
 * Pick a registered product. Resolves with the product, or null if cancelled.
 * `suggested` ids are shown first.
 */
export function pickProduct({ title = 'వస్తువు ఎంచుకోండి', suggested = [], subtitle = null } = {}) {
  return new Promise((resolve) => {
    let picked = null;
    const list = h('div', { class: 'list' });
    const all = products.getProducts().filter((p) => p.active);
    const row = (p) => productRow(p, () => choose(p), subtitle ? subtitle(p) : null);   // `subtitle` lets a screen show another price

    const render = () => {
      clear(list);
      let items;
      {
        const sug = suggested.map((id) => all.find((p) => p.id === id)).filter(Boolean);
        const rec = products.recentProducts(all).filter((p) => !sug.includes(p));
        const rest = all.filter((p) => !sug.includes(p) && !rec.includes(p));
        if (sug.length) list.append(h('div', { class: 'list-label' }, 'బహుశా ఇవి'));
        sug.forEach((p) => list.append(row(p)));
        if (rec.length) list.append(h('div', { class: 'list-label' }, 'ఇటీవల వాడినవి'));
        rec.forEach((p) => list.append(row(p)));
        if (rest.length && (sug.length || rec.length)) list.append(h('div', { class: 'list-label' }, 'అన్ని వస్తువులు'));
        items = rest;
      }
      items.forEach((p) => list.append(row(p)));
      if (!list.children.length) list.append(h('p', { class: 'empty' }, all.length ? 'ఏ వస్తువూ దొరకలేదు' : 'ముందు "వస్తువులు" లో వస్తువులను జోడించండి'));
    };
    const choose = (p) => { picked = p; sheet.close(); };
    const sheet = openSheet({
      title, body: list, tone: 'picker',
      onClose: () => resolve(picked),
    });
    render();
  });
}

/** Chips for selecting a variant (or "by weight" for rate products). */
export function variantChips(product, selectedId, onSelect, { allowRate = false, rateText = '', priceOf = (v) => formatMoney(v.price) } = {}) {
  const chips = [];
  if (allowRate) chips.push(chip(rateText || 'కొలత ప్రకారం', selectedId == null, () => onSelect(null)));
  for (const v of product.variants) {
    chips.push(chip(`${variantLabel(v)} · ${priceOf(v)}`, selectedId === v.id, () => onSelect(v.id)));
  }
  return h('div', { class: 'chips' }, chips);
}

export function chip(label, active, onClick, cls = '') {
  return h('button', { type: 'button', class: `chip ${active ? 'active' : ''} ${cls}`, 'aria-pressed': String(!!active), onclick: onClick }, label);
}
