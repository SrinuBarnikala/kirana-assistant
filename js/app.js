// app.js — start-up, tab navigation, service worker registration.

import * as storage from './storage.js';
import * as products from './products.js';
import * as billing from './billing.js';
import * as restock from './restock.js';
import * as notes from './notes.js';
import { h, icon, clear, btn, toast } from './ui.js';
import { renderProducts } from './views/products-view.js';
import { renderCalculator } from './views/calculator-view.js';
import { renderBill } from './views/bill-view.js';
import { renderRestock } from './views/restock-view.js';
import { openNotes } from './views/notes-view.js';
import { renderSettings, applyTextSize, backupAgeDays } from './views/settings-view.js';

const TABS = [
  { id: 'products', label: 'వస్తువులు', ico: 'products', title: 'వస్తువులు', render: renderProducts },
  { id: 'calc', label: 'లెక్కలు', ico: 'calc', title: 'లెక్కలు', render: renderCalculator },
  { id: 'bill', label: 'బిల్లు', ico: 'bill', title: 'కస్టమర్ బిల్లు', render: renderBill },
  { id: 'restock', label: 'కొనుగోలు', ico: 'cart', title: 'కొనాల్సిన లిస్ట్', render: renderRestock },
];

const viewEl = document.getElementById('view');
const navEl = document.getElementById('nav');
const titleEl = document.getElementById('app-title');
const headerLeft = document.getElementById('header-left');
const headerRight = document.getElementById('header-right');
const bannerEl = document.getElementById('banner');

let current = null;      // 'products' | 'calc' | 'bill' | 'restock' | 'settings'
let previous = 'bill';
let cleanup = null;

function go(id) {
  if (cleanup) { try { cleanup(); } catch { /* ignore */ } cleanup = null; }
  if (id === 'settings' && current !== 'settings') previous = current || 'bill';
  current = id;
  clear(viewEl);
  viewEl.scrollTop = 0;
  const isSettings = id === 'settings';
  const tab = TABS.find((t) => t.id === id);
  titleEl.textContent = isSettings ? 'సెట్టింగ్స్ & బ్యాకప్' : tab.title;

  clear(headerLeft);
  clear(headerRight);
  if (isSettings) headerLeft.append(h('button', { class: 'icon-btn light', 'aria-label': 'వెనక్కి', onclick: () => go(previous) }, icon('back')));
  else {
    // notes live in the header (not a 5th bottom tab, which would crowd the bar)
    headerLeft.append(h('button', { class: 'icon-btn light', 'aria-label': 'నోట్స్', onclick: openNotes }, icon('note')));
    headerRight.append(h('button', { class: 'icon-btn light', 'aria-label': 'సెట్టింగ్స్, బ్యాకప్', onclick: () => go('settings') }, icon('gear')));
  }

  document.body.dataset.screen = id;
  try {
    cleanup = (isSettings ? renderSettings : tab.render)(viewEl);
  } catch (e) {
    console.error('screen failed to draw', e);
    cleanup = null;
    clear(viewEl).append(h('div', { class: 'empty-state' },
      h('p', { class: 'empty-title' }, 'ఈ స్క్రీన్ తెరవలేకపోయాను'),
      h('p', {}, 'మీ సమాచారం సురక్షితంగా ఉంది.'),
      btn('మళ్ళీ ప్రయత్నించండి', { cls: 'btn-primary', onClick: () => go(id) })));
  }
  drawNav();
  drawBanner();
}

function drawNav() {
  clear(navEl);
  for (const t of TABS) {
    navEl.append(h('button', {
      type: 'button', class: `nav-btn ${current === t.id ? 'active' : ''}`, 'aria-current': current === t.id ? 'page' : null,
      onclick: () => go(t.id),
    }, icon(t.ico), h('span', {}, t.label)));
  }
}

async function drawBanner() {
  clear(bannerEl);
  bannerEl.hidden = true;
  if (current !== 'products' || !products.getProducts().length) return;   // keep the bill screen roomy
  const age = await backupAgeDays().catch(() => null);
  if (age != null && age < 7) return;
  bannerEl.hidden = false;
  bannerEl.append(
    h('span', {}, age == null ? 'మీ సమాచారానికి ఇంకా బ్యాకప్ లేదు.' : `బ్యాకప్ తీసి ${age} రోజులైంది.`),
    btn('బ్యాకప్ తీయి', { cls: 'btn-sm btn-light', onClick: () => go('settings') }));
}

document.addEventListener('backup-done', drawBanner);

// Safety net: an unexpected error must never leave a blank screen or lose data.
let lastErrorToast = 0;
function reportProblem(e) {
  console.error('unexpected error', e);
  if (Date.now() - lastErrorToast < 5000) return;     // do not spam
  lastErrorToast = Date.now();
  toast('ఏదో చిన్న సమస్య వచ్చింది. మళ్ళీ ప్రయత్నించండి. మీ సమాచారం సురక్షితంగా ఉంది.', { kind: 'warn', ms: 6000 });
}
window.addEventListener('error', (ev) => reportProblem(ev.error || ev.message));
window.addEventListener('unhandledrejection', (ev) => reportProblem(ev.reason));

function fatal(message) {
  clear(viewEl).append(h('div', { class: 'empty-state' },
    h('div', { class: 'empty-emoji', 'aria-hidden': 'true' }, '⚠️'),
    h('p', { class: 'empty-title' }, 'యాప్ తెరవలేకపోయాను'),
    h('p', {}, message),
    btn('మళ్ళీ ప్రయత్నించండి', { cls: 'btn-primary', onClick: () => location.reload() })));
  navEl.hidden = true;
}

async function start() {
  try {
    await storage.openDatabase();
  } catch (e) {
    console.error(e);
    return fatal('ఈ బ్రౌజర్‌లో సమాచారం నిల్వ చేయడం కుదరడం లేదు. "ప్రైవేట్/ఇన్‌కాగ్నిటో" విండో వాడకండి; Chrome సాధారణ విండోలో తెరవండి.');
  }
  await products.loadProducts();
  await billing.loadActiveBill();
  await restock.loadRestock();
  await notes.loadNotes();
  applyTextSize(await storage.getSetting('textSize', 'normal'));
  // ask the browser not to evict our data when the phone is low on space
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  const first = products.getProducts().length === 0 ? 'products' : 'bill';
  go(first);
  registerServiceWorker();
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('service worker failed', e));
  });
  if (document.readyState === 'complete') navigator.serviceWorker.register('./sw.js').catch(() => {});
}

start();
