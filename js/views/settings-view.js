// settings-view.js — backup, restore, history, text size, storage & app info.

import * as storage from '../storage.js';
import * as backup from '../backup.js';
import * as products from '../products.js';
import * as billing from '../billing.js';
import { h, icon, btn, clear, toast, openSheet, confirmDialog, infoDialog, chip } from '../ui.js';
import { formatMoney, lineDetail } from '../pricing.js';
import { formatDateTimeTe, formatBytes } from '../utils.js';

export const APP_VERSION = '1.1.0';

export function applyTextSize(size) {
  const root = document.documentElement;
  root.classList.remove('ts-large', 'ts-xl');
  if (size === 'large') root.classList.add('ts-large');
  if (size === 'xl') root.classList.add('ts-xl');
}

export async function backupAgeDays() {
  const last = await storage.getSetting('lastBackupAt', null);
  if (!last) return null;
  return Math.floor((Date.now() - Date.parse(last)) / 86400000);
}

export function renderSettings(container) {
  const root = h('div', { class: 'settings' });
  container.append(root);
  draw();
  return () => {};

  async function draw() {
    const [lastBackup, history, size, snap] = await Promise.all([
      storage.getSetting('lastBackupAt', null),
      storage.getSetting('historyEnabled', true),
      storage.getSetting('textSize', 'normal'),
      backup.getSnapshotInfo().catch(() => null),
    ]);
    const days = lastBackup ? Math.floor((Date.now() - Date.parse(lastBackup)) / 86400000) : null;
    clear(root);

    // --- backup ---
    root.append(card('బ్యాకప్ (భద్రపరచడం)',
      h('p', { class: 'card-note' }, 'మీ వస్తువులు, ధరలు అన్నీ ఈ ఫోన్‌లోనే ఉంటాయి. ఫోన్ పోతే/మారితే బ్యాకప్ ఫైల్ ఉంటేనే తిరిగి వస్తాయి. అప్పుడప్పుడు బ్యాకప్ తీసి WhatsApp లో మీకే పంపుకోండి.'),
      h('p', { class: `backup-status ${days == null || days >= 7 ? 'warn' : 'ok'}` },
        lastBackup ? `చివరి బ్యాకప్: ${formatDateTimeTe(lastBackup)} (${days === 0 ? 'ఈరోజు' : days + ' రోజుల క్రితం'})` : 'ఇంకా బ్యాకప్ తీయలేదు!'),
      btn('బ్యాకప్ ఫైల్ డౌన్‌లోడ్', { cls: 'btn-primary btn-xl', ico: 'download', onClick: () => doBackup('all', 'download') }),
      canShareFiles() ? btn('WhatsApp / ఇతర యాప్ కు పంపండి', { cls: 'btn-outline btn-xl', ico: 'share', onClick: () => doBackup('all', 'share') }) : null,
      h('details', { class: 'more' }, h('summary', {}, 'వస్తువులు & ధరలు మాత్రమే'),
        h('p', { class: 'card-note' }, 'బిల్లుల చరిత్ర లేకుండా, వస్తువులు మరియు ధరల ఫైల్ మాత్రమే.'),
        btn('వస్తువుల ఫైల్ డౌన్‌లోడ్', { cls: 'btn-outline', ico: 'download', onClick: () => doBackup('products', 'download') }),
        canShareFiles() ? btn('వస్తువుల ఫైల్ పంపండి', { cls: 'btn-outline', ico: 'share', onClick: () => doBackup('products', 'share') }) : null)));

    // --- restore ---
    const picker = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: onPickFile });
    root.append(card('బ్యాకప్ నుండి తిరిగి తెచ్చుకోండి',
      h('p', { class: 'card-note' }, 'కొత్త ఫోన్‌లో లేదా పాత సమాచారం పోయినప్పుడు, బ్యాకప్ ఫైల్ ఎంచుకోండి. మొదట మీ ప్రస్తుత సమాచారం భద్రపరచబడుతుంది.'),
      picker,
      btn('బ్యాకప్ ఫైల్ ఎంచుకోండి', { cls: 'btn-outline btn-xl', ico: 'upload', onClick: () => picker.click() }),
      snap ? btn(`చివరి రీస్టోర్ వెనక్కి తీసుకో (${snap.products} వస్తువులు)`, { cls: 'btn-ghost', onClick: onUndo }) : null));

    // --- history ---
    root.append(card('బిల్లుల చరిత్ర',
      h('label', { class: 'switch-row' },
        h('input', { type: 'checkbox', checked: history, onchange: async (e) => { await storage.setSetting('historyEnabled', e.target.checked); toast(e.target.checked ? 'బిల్లులు సేవ్ అవుతాయి' : 'బిల్లులు సేవ్ కావు'); } }),
        h('span', {}, 'పూర్తయిన బిల్లులను సేవ్ చేయి')),
      btn('పాత బిల్లులు చూడండి', { cls: 'btn-outline', ico: 'history', onClick: openHistory })));

    // --- text size ---
    root.append(card('అక్షరాల సైజు',
      h('div', { class: 'chips' }, [['normal', 'మామూలు'], ['large', 'పెద్దది'], ['xl', 'చాలా పెద్దది']].map(([v, label]) =>
        chip(label, size === v, async () => { await storage.setSetting('textSize', v); applyTextSize(v); draw(); })))));

    // --- storage + info ---
    const info = h('div', { class: 'info-list' });
    root.append(card('నిల్వ & యాప్ సమాచారం', info));
    fillInfo(info);
  }

  async function fillInfo(info) {
    const bills = await storage.getAll('bills').catch(() => []);
    const rows = [
      ['వస్తువులు', String(products.getProducts().length)],
      ['సేవ్ అయిన బిల్లులు', String(bills.length)],
    ];
    try {
      if (navigator.storage && navigator.storage.estimate) {
        const e = await navigator.storage.estimate();
        rows.push(['వాడిన నిల్వ', `${formatBytes(e.usage || 0)}`]);
      }
      if (navigator.storage && navigator.storage.persisted) {
        rows.push(['శాశ్వత నిల్వ', (await navigator.storage.persisted()) ? 'అవును ✔' : 'లేదు (ఫోన్ స్థలం తక్కువైతే బ్రౌజర్ తొలగించవచ్చు — బ్యాకప్ తీసుకోండి)']);
      }
    } catch { /* optional info */ }
    rows.push(['యాప్ వెర్షన్', APP_VERSION], ['ఇంటర్నెట్ లేకుండా', 'వస్తువులు, లెక్కలు, బిల్లులు పని చేస్తాయి']);
    clear(info).append(...rows.map(([k, v]) => h('div', { class: 'info-row' }, h('span', { class: 'info-k' }, k), h('span', { class: 'info-v' }, v))));
  }

  async function onPickFile(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    let text;
    try { text = await file.text(); } catch { return infoDialog('ఫైల్ చదవలేకపోయాను.', { title: 'తప్పు' }); }
    const parsed = backup.parseBackup(text);
    if (!parsed.ok) return infoDialog(parsed.message, { title: 'ఈ ఫైల్ వాడలేము' });
    openRestoreConfirm(parsed.backup, file.name);
  }

  function openRestoreConfirm(bk, fileName) {
    const s = backup.summarizeBackup(bk);
    let mode = 'replace';
    const modeBox = h('div', { class: 'type-list' });
    const drawModes = () => {
      clear(modeBox);
      [['replace', 'పూర్తిగా మార్చు (సిఫార్సు)', 'ఇప్పుడున్న వస్తువుల స్థానంలో ఈ ఫైల్‌లోని వస్తువులు వస్తాయి.'],
        ['merge', 'కలుపు', 'ఇప్పుడున్నవి అలాగే ఉంటాయి; ఫైల్‌లోని కొత్తవి కలుస్తాయి. ఒకటే వస్తువు ఉంటే కొత్తది ఉంచుతుంది.']]
        .forEach(([id, title, hint]) => modeBox.append(h('button', { type: 'button', class: `type-card ${mode === id ? 'active' : ''}`, onclick: () => { mode = id; drawModes(); } },
          h('span', { class: 'type-title' }, title), h('span', { class: 'type-hint' }, hint))));
    };
    drawModes();
    const sheet = openSheet({
      title: 'తిరిగి తెచ్చుకోవాలా?',
      body: [
        h('div', { class: 'info-list' },
          infoRow('ఫైల్', fileName),
          s.exportedAt ? infoRow('బ్యాకప్ తీసిన తేదీ', formatDateTimeTe(s.exportedAt)) : null,
          s.products != null ? infoRow('వస్తువులు', String(s.products)) : null,
          s.bills != null ? infoRow('బిల్లులు', String(s.bills)) : null),
        modeBox,
        h('p', { class: 'card-note' }, 'ఇప్పటి సమాచారం ముందే భద్రపరచబడుతుంది. నచ్చకపోతే "చివరి రీస్టోర్ వెనక్కి తీసుకో" నొక్కవచ్చు.')],
      footer: [btn('రద్దు', { cls: 'btn-ghost', onClick: () => sheet.close() }),
        btn('తిరిగి తెచ్చుకో', { cls: 'btn-primary', ico: 'check', onClick: async () => {
          sheet.close();
          const r = await backup.restoreBackup(bk, mode);
          if (r.ok) {
            await products.loadProducts();
            await billing.loadActiveBill();
            const size = await storage.getSetting('textSize', 'normal'); applyTextSize(size);
            await infoDialog('బ్యాకప్ విజయవంతంగా తిరిగి వచ్చింది ✔', { title: 'పూర్తయింది' });
            draw();
          } else {
            await infoDialog(r.message, { title: 'రీస్టోర్ కాలేదు' });
          }
        } })],
    });
  }

  async function onUndo() {
    if (!(await confirmDialog('చివరి రీస్టోర్‌కు ముందు ఉన్న సమాచారాన్ని తిరిగి పెట్టాలా? ఇప్పటి సమాచారం పోతుంది.', { yes: 'వెనక్కి తీసుకో', danger: true }))) return;
    const r = await backup.undoRestore();
    if (r.ok) { await products.loadProducts(); await billing.loadActiveBill(); toast('పాత సమాచారం తిరిగి వచ్చింది ✔'); draw(); }
    else infoDialog(r.message, { title: 'తప్పు' });
  }
}

const infoRow = (k, v) => h('div', { class: 'info-row' }, h('span', { class: 'info-k' }, k), h('span', { class: 'info-v' }, v));
const card = (title, ...children) => h('section', { class: 'card' }, h('h2', {}, title), ...children);

function canShareFiles() {
  try {
    return !!(navigator.canShare && navigator.share && navigator.canShare({ files: [new File(['{}'], 'x.json', { type: 'application/json' })] }));
  } catch { return false; }
}

async function doBackup(scope, how) {
  try {
    const bk = await backup.createBackup(scope);
    const name = backup.backupFilename(scope);
    const file = new File([backup.serializeBackup(bk)], name, { type: 'application/json' });
    if (how === 'share') {
      try { await navigator.share({ files: [file], title: 'కిరాణా బ్యాకప్' }); }
      catch (e) { if (e && e.name === 'AbortError') return; throw e; }
    } else {
      const url = URL.createObjectURL(file);
      const a = h('a', { href: url, download: name });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    }
    await backup.markBackupDone();
    await infoDialog(how === 'share' ? 'బ్యాకప్ పంపబడింది ✔' : `బ్యాకప్ ఫైల్ డౌన్‌లోడ్ అయింది ✔\n(${name})\nడౌన్‌లోడ్స్ ఫోల్డర్‌లో చూడండి. WhatsApp లో మీకే పంపుకుంటే సురక్షితం.`, { title: 'బ్యాకప్ పూర్తి' });
    document.dispatchEvent(new CustomEvent('backup-done'));
  } catch (e) {
    console.error(e);
    infoDialog('బ్యాకప్ తీయలేకపోయాను. మళ్ళీ ప్రయత్నించండి.', { title: 'తప్పు' });
  }
}

// ---- bill history --------------------------------------------------------------------

export async function openHistory() {
  const bills = await billing.listBills(100);
  const list = h('div', { class: 'list' });
  if (!bills.length) list.append(h('p', { class: 'empty' }, 'ఇంకా బిల్లులు సేవ్ కాలేదు'));
  bills.forEach((b) => list.append(h('button', { type: 'button', class: 'row', onclick: () => openBillDetail(b) },
    h('span', { class: 'row-main' }, h('span', { class: 'row-title' }, formatDateTimeTe(b.finishedAt)), h('span', { class: 'row-sub' }, `${b.items.length} వస్తువులు`)),
    h('span', { class: 'row-price' }, formatMoney(b.total)))));
  openSheet({ title: 'పాత బిల్లులు', body: list });
}

function openBillDetail(b) {
  const sheet = openSheet({
    title: formatDateTimeTe(b.finishedAt),
    body: [
      h('div', { class: 'list' }, b.items.map((it) => h('div', { class: 'row static' },
        h('span', { class: 'row-main' }, h('span', { class: 'row-title' }, it.productName), h('span', { class: 'row-sub' }, lineDetail(it))),
        h('span', { class: 'row-price' }, formatMoney(it.total))))),
      h('div', { class: 'info-list' },
        infoRow('మొత్తం', formatMoney(b.total)),
        b.received != null ? infoRow('ఇచ్చింది', formatMoney(b.received)) : null,
        b.received != null ? infoRow(b.due ? 'ఇంకా ఇవ్వాలి' : 'తిరిగి ఇచ్చింది', formatMoney(b.due || b.change)) : null)],
    footer: [btn('ఈ బిల్లు తొలగించు', { cls: 'btn-danger-outline', ico: 'trash', onClick: async () => {
      if (await confirmDialog('ఈ బిల్లును తొలగించాలా?', { yes: 'తొలగించు', danger: true })) { await billing.deleteBill(b.id); sheet.close(); toast('తొలగించబడింది'); }
    } })],
  });
}
