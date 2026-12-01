// notes.js — the shopkeeper's notes ("2 కిలోల బియ్యం మాత్రమే ఉంది", "చక్కెర 2 రోజుల్లో అయిపోతుంది").
// State + rules only (no DOM). Each note gets the date and time it was written.
// Stored as one list in the settings store (like the restock list), so no database upgrade is needed
// and the notes are included in backups.

import * as storage from './storage.js';
import { uid, nowISO, normalizeText } from './utils.js';

const KEY = 'notes';
export const MAX_NOTE = 2000;

/** note: { id, text, createdAt (ISO), updatedAt (ISO), via: 'typed'|'voice', lang, done } */
let notes = [];
const listeners = new Set();

export const getNotes = () => notes;
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }

function commit(next) {
  notes = next;
  listeners.forEach((fn) => fn(notes));
  storage.setSetting(KEY, notes).catch(() => { /* best-effort, like the bill draft */ });
}

const validNote = (n) => n && typeof n === 'object' && typeof n.id === 'string' && typeof n.text === 'string'
  && typeof n.createdAt === 'string' && !isNaN(new Date(n.createdAt));

/** Restore saved notes at start-up. A damaged list is ignored, never fatal. */
export async function loadNotes() {
  try {
    const saved = await storage.getSetting(KEY, null);
    if (Array.isArray(saved) && saved.every(validNote)) {
      notes = saved.map((n) => ({ via: 'typed', lang: '', done: false, updatedAt: n.createdAt, ...n }));
      listeners.forEach((fn) => fn(notes));
    }
  } catch { /* start with no notes */ }
  return notes;
}

/** Trim; refuse empty text; very long text is cut (a note is a note, not a document). */
export function cleanText(text) {
  return String(text == null ? '' : text).replace(/\r\n/g, '\n').trim().slice(0, MAX_NOTE);
}

/** Returns { ok:true, note } or { ok:false, reason:'empty' } */
export function addNote({ text, via = 'typed', lang = '' }) {
  const t = cleanText(text);
  if (!t) return { ok: false, reason: 'empty' };
  const now = nowISO();
  const note = { id: uid(), text: t, createdAt: now, updatedAt: now, via: via === 'voice' ? 'voice' : 'typed', lang, done: false };
  commit([...notes, note]);
  return { ok: true, note };
}

/** Edit the text (e.g. fix a word the microphone got wrong). The original date/time is kept. */
export function updateNote(id, text) {
  const t = cleanText(text);
  if (!t) return { ok: false, reason: 'empty' };
  if (!notes.some((n) => n.id === id)) return { ok: false, reason: 'missing' };
  commit(notes.map((n) => (n.id === id ? { ...n, text: t, updatedAt: nowISO() } : n)));
  return { ok: true };
}

export function toggleDone(id) {
  commit(notes.map((n) => (n.id === id ? { ...n, done: !n.done } : n)));
}

export function removeNote(id) {
  const index = notes.findIndex((n) => n.id === id);
  if (index < 0) return null;
  const note = notes[index];
  commit(notes.filter((n) => n.id !== id));
  return { note, index };
}

export function restoreNote({ note, index }) {
  const next = [...notes];
  next.splice(Math.min(index, next.length), 0, note);
  commit(next);
}

// ---- finding and grouping (pure) -------------------------------------------------------------------

/** Notes containing every typed word (Telugu / English, case and spacing tolerant). Empty query = all. */
export function searchNotes(list, query) {
  const words = normalizeText(query).split(' ').filter(Boolean);
  if (!words.length) return list;
  return list.filter((n) => { const t = normalizeText(n.text); return words.every((w) => t.includes(w)); });
}

/** Local calendar day of an ISO time, "2026-12-01" (the shopkeeper's own day, not UTC). */
export function dayKey(isoOrDate) {
  const d = new Date(isoOrDate);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * Newest first, grouped by day: [{ key, kind:'today'|'yesterday'|'date', date:'2026-11-28', items:[…] }]
 * `now` is a parameter so tests do not depend on today's date.
 */
export function groupByDay(list, now = new Date()) {
  const today = dayKey(now);
  const y = new Date(now); y.setDate(y.getDate() - 1);
  const yesterday = dayKey(y);
  const sorted = [...list].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  const groups = [];
  for (const n of sorted) {
    const key = dayKey(n.createdAt);
    let g = groups[groups.length - 1];
    if (!g || g.key !== key) {
      g = { key, kind: key === today ? 'today' : key === yesterday ? 'yesterday' : 'date', date: key, items: [] };
      groups.push(g);
    }
    g.items.push(n);
  }
  return groups;
}

/** "9:05 PM" */
export function timeLabel(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const h24 = d.getHours(), h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(d.getMinutes()).padStart(2, '0')} ${h24 < 12 ? 'AM' : 'PM'}`;
}

/** "28/11/2026" from a day key "2026-11-28" */
export function dayLabel(key) {
  const [y, m, d] = key.split('-');
  return `${d}/${m}/${y}`;
}
