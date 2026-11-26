// utils.js — small shared helpers (no DOM dependency, safe to import in Node tests)

export function uid() {
  if (globalThis.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

export const nowISO = () => new Date().toISOString();

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

// ---- Telugu / text helpers -------------------------------------------------

const TELUGU_DIGITS = '౦౧౨౩౪౫౬౭౮౯';

export function teluguDigitsToAscii(s) {
  return String(s).replace(/[౦-౯]/g, (c) => String(TELUGU_DIGITS.indexOf(c)));
}

/** Lower-case, NFC, remove zero-width chars, Telugu digits -> ASCII, collapse spaces. */
export function normalizeText(s) {
  return teluguDigitsToAscii(String(s || ''))
    .normalize('NFC')
    .replace(/[​-‍﻿]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Split into word tokens (letters/digits kept, punctuation dropped). */
export function words(s) {
  return normalizeText(s)
    .replace(/[^\p{L}\p{M}\p{N}.₹]+/gu, ' ')
    .split(' ')
    .filter(Boolean);
}

/** Very light Telugu "stemming": drop common trailing plural/case endings. */
export function stem(token) {
  let t = token;
  if (t.length > 3) t = t.replace(/(ులు|లు|ల)$/u, '');
  if (t.length > 2) t = t.replace(/[ుిీా]$/u, '');
  return t;
}

export function levenshtein(a, b) {
  const x = Array.from(a), y = Array.from(b);
  if (!x.length) return y.length;
  if (!y.length) return x.length;
  let prev = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[y.length];
}

/** 0..1 similarity of two single words (after stemming). */
export function wordSimilarity(a, b) {
  const sa = stem(a), sb = stem(b);
  if (!sa || !sb) return 0;
  if (sa === sb) return 1;
  const len = Math.max(Array.from(sa).length, Array.from(sb).length);
  if (len < 3) return 0;
  const sim = 1 - levenshtein(sa, sb) / len;
  return sim >= 0.74 ? sim : 0;
}

/**
 * Score how well a spoken/typed phrase matches a candidate name (0..1).
 * Rewards candidates that contain all the words in the phrase.
 */
export function phraseScore(phrase, candidate) {
  const q = words(phrase), c = words(candidate);
  if (!q.length || !c.length) return 0;
  let matched = 0, used = new Set();
  for (const w of q) {
    let best = 0, bi = -1;
    c.forEach((cw, i) => {
      if (used.has(i)) return;
      const s = wordSimilarity(w, cw);
      if (s > best) { best = s; bi = i; }
    });
    if (bi >= 0) { used.add(bi); matched += best; }
  }
  const coverQ = matched / q.length;
  const coverC = matched / c.length;
  return coverQ * 0.7 + coverC * 0.3;
}

// ---- dates -----------------------------------------------------------------

export function pad2(n) { return String(n).padStart(2, '0'); }

export function dateStamp(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** "26/11/2026 4:25 PM" — 12-hour clock with AM/PM */
export function formatDateTimeTe(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const h24 = d.getHours();
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()} ${h12}:${pad2(d.getMinutes())} ${h24 < 12 ? 'AM' : 'PM'}`;
}

export function formatBytes(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(1) + ' MB';
}
