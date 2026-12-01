// notes-view.js — notes panel (opened from the header icon, not a bottom tab) and the add/edit sheet.
// The shopkeeper types, or taps the mic on his phone keyboard (Gboard) and speaks in any language.
// Rules live in notes.js; there is no speech code in the app itself.

import * as notes from '../notes.js';
import { h, icon, btn, clear, toast, openSheet, chip } from '../ui.js';

export function openNotes() {
  const state = { query: '', hideDone: false };

  const search = h('input', { class: 'input', type: 'search', placeholder: 'నోట్స్‌లో వెతకండి', 'aria-label': 'నోట్స్‌లో వెతకండి', autocomplete: 'off' });
  search.addEventListener('input', () => { state.query = search.value; draw(); });
  const tools = h('div', { class: 'notes-tools' });
  const list = h('div', { class: 'notes-list' });
  const newBtn = btn('కొత్త నోట్ రాయండి', { cls: 'btn-primary btn-xl', ico: 'plus', onClick: () => openNoteEditor() });

  function draw() {
    const all = notes.getNotes();
    clear(tools); clear(list);
    if (!all.length) {
      list.append(h('div', { class: 'empty-state small' },
        h('p', { class: 'empty-title' }, 'ఇంకా నోట్స్ లేవు'),
        h('p', {}, 'షాపు గురించి ఏదైనా రాయండి లేదా చెప్పండి. ఉదా: "బియ్యం 2 కిలోలే ఉన్నాయి", "చక్కెర 2 రోజుల్లో అయిపోతుంది". తేదీ, సమయం తనే వేస్తుంది.')));
      return;
    }
    tools.append(search, chip('పూర్తయినవి దాచు', state.hideDone, () => { state.hideDone = !state.hideDone; draw(); }));
    const shown = notes.searchNotes(state.hideDone ? all.filter((n) => !n.done) : all, state.query);
    if (!shown.length) { list.append(h('p', { class: 'empty' }, 'ఏ నోట్ దొరకలేదు')); return; }
    for (const g of notes.groupByDay(shown)) {
      const label = g.kind === 'today' ? `ఈ రోజు · ${notes.dayLabel(g.date)}` : g.kind === 'yesterday' ? `నిన్న · ${notes.dayLabel(g.date)}` : notes.dayLabel(g.date);
      list.append(h('div', { class: 'list-label note-day' }, label), ...g.items.map(noteCard));
    }
  }

  function noteCard(n) {
    return h('article', { class: `note-card ${n.done ? 'done' : ''}` },
      h('button', { type: 'button', class: `note-check ${n.done ? 'on' : ''}`, role: 'checkbox', 'aria-checked': String(n.done), 'aria-label': n.done ? 'పూర్తి కాలేదని గుర్తు పెట్టు' : 'పూర్తయిందని గుర్తు పెట్టు', onclick: () => notes.toggleDone(n.id) }, icon('check')),
      h('button', { type: 'button', class: 'note-body', 'aria-label': 'నోట్ మార్చండి', onclick: () => openNoteEditor({ note: n }) },
        h('div', { class: 'note-text' }, n.text),
        h('div', { class: 'note-meta' }, `${notes.timeLabel(n.createdAt)}${n.updatedAt && n.updatedAt !== n.createdAt ? ' · మార్చారు' : ''}`)),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'తొలగించు', onclick: () => removeWithUndo(n.id) }, icon('trash')));
  }

  const unsub = notes.subscribe(draw);
  openSheet({ title: 'నోట్స్', body: [newBtn, tools, list], onClose: unsub });
  draw();
}

function removeWithUndo(id) {
  const removed = notes.removeNote(id);
  if (!removed) return;
  toast('నోట్ తొలగించబడింది', { action: { label: 'వెనక్కి', onClick: () => notes.restoreNote(removed) } });
}

// ---- add / edit one note ----------------------------------------------------------------------------

export function openNoteEditor({ note = null } = {}) {
  const ta = h('textarea', {
    class: 'input textarea note-input', rows: 6, 'aria-label': 'నోట్', value: note ? note.text : '',
    placeholder: 'ఉదా: చక్కెర 2 రోజుల్లో అయిపోతుంది',
  });
  const status = h('div', { class: 'note-status warn', role: 'status', 'aria-live': 'polite' });

  function onSave() {
    const r = note ? notes.updateNote(note.id, ta.value) : notes.addNote({ text: ta.value });
    if (!r.ok) { status.textContent = 'నోట్ ఖాళీగా ఉంది. ఏదైనా రాయండి.'; return; }
    sheet.close();
    toast('నోట్ సేవ్ అయింది ✔');
  }

  const sheet = openSheet({
    title: note ? 'నోట్ మార్చండి' : 'కొత్త నోట్',
    body: [ta, status, h('p', { class: 'field-hint' }, 'టైప్ చేయండి, లేదా కీబోర్డ్‌లోని మైక్ నొక్కి మీ భాషలో చెప్పండి.')],
    footer: [btn('రద్దు', { cls: 'btn-ghost', onClick: () => sheet.close() }), btn('సేవ్ చేయి', { cls: 'btn-primary', ico: 'check', onClick: onSave })],
  });
  if (!note) ta.focus();                       // open the keyboard straight away so the mic is one tap away
  return sheet;
}
