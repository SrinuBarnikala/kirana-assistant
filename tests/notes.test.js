import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeIDB } from './fake-idb.js';
import * as storage from '../js/storage.js';
import * as notes from '../js/notes.js';
import * as backup from '../js/backup.js';

beforeEach(async () => {
  await storage.closeDatabase();
  globalThis.indexedDB = createFakeIDB();
  // start every test from an empty list
  for (const n of [...notes.getNotes()]) notes.removeNote(n.id);
});

const tick = () => new Promise((r) => setTimeout(r, 20));

test('a note keeps its text, date and time, and how it was written', () => {
  const r = notes.addNote({ text: '  బియ్యం 2 కిలోలే ఉన్నాయి  ', via: 'voice', lang: 'te-IN' });
  assert.ok(r.ok);
  assert.equal(r.note.text, 'బియ్యం 2 కిలోలే ఉన్నాయి');
  assert.equal(r.note.via, 'voice');
  assert.equal(r.note.lang, 'te-IN');
  assert.equal(r.note.done, false);
  assert.ok(!isNaN(new Date(r.note.createdAt)));
  assert.equal(notes.getNotes().length, 1);
});

test('empty or blank notes are refused; very long ones are cut; unknown "via" becomes typed', () => {
  assert.deepEqual(notes.addNote({ text: '   \n ' }), { ok: false, reason: 'empty' });
  assert.deepEqual(notes.addNote({ text: undefined }), { ok: false, reason: 'empty' });
  assert.equal(notes.addNote({ text: 'a'.repeat(5000) }).note.text.length, notes.MAX_NOTE);
  assert.equal(notes.addNote({ text: 'x', via: 'hacked' }).note.via, 'typed');
});

test('notes survive closing and reopening the app', async () => {
  notes.addNote({ text: 'చక్కెర 2 రోజుల్లో అయిపోతుంది' });
  notes.addNote({ text: 'sugar will run out in 2 days', via: 'voice' });
  await tick();
  const onDisk = await storage.getSetting('notes', null);
  assert.equal(onDisk.length, 2);
  await storage.closeDatabase();
  const loaded = await notes.loadNotes();
  assert.deepEqual(loaded.map((n) => n.text), ['చక్కెర 2 రోజుల్లో అయిపోతుంది', 'sugar will run out in 2 days']);
});

test('a damaged saved list is ignored, not fatal', async () => {
  await storage.setSetting('notes', [{ id: 1, text: 5 }]);
  const before = notes.getNotes().length;
  await notes.loadNotes();
  assert.equal(notes.getNotes().length, before);
});

test('editing fixes the text but keeps the original date and time; empty edits are refused', async () => {
  const { note } = notes.addNote({ text: 'rise 2 kg' });
  await tick();
  assert.deepEqual(notes.updateNote(note.id, ' rice 2 kg '), { ok: true });
  const n = notes.getNotes().find((x) => x.id === note.id);
  assert.equal(n.text, 'rice 2 kg');
  assert.equal(n.createdAt, note.createdAt);
  assert.ok(n.updatedAt >= note.createdAt);
  assert.equal(notes.updateNote(note.id, '  ').ok, false);
  assert.equal(notes.updateNote('nope', 'x').reason, 'missing');
});

test('tick as done and back; delete with undo puts it back in the same place', () => {
  const a = notes.addNote({ text: 'a' }).note, b = notes.addNote({ text: 'b' }).note;
  notes.toggleDone(a.id);
  assert.equal(notes.getNotes()[0].done, true);
  notes.toggleDone(a.id);
  assert.equal(notes.getNotes()[0].done, false);
  const removed = notes.removeNote(a.id);
  assert.deepEqual(notes.getNotes().map((n) => n.id), [b.id]);
  notes.restoreNote(removed);
  assert.deepEqual(notes.getNotes().map((n) => n.id), [a.id, b.id]);
  assert.equal(notes.removeNote('nope'), null);
});

test('search finds notes by any typed words, in Telugu or English, ignoring case', () => {
  notes.addNote({ text: 'బియ్యం 2 కిలోలే ఉన్నాయి' });
  notes.addNote({ text: 'Sugar will run out in 2 days' });
  notes.addNote({ text: 'Call the milk supplier' });
  const all = notes.getNotes();
  assert.equal(notes.searchNotes(all, '').length, 3);
  assert.deepEqual(notes.searchNotes(all, 'SUGAR days').map((n) => n.text), ['Sugar will run out in 2 days']);
  assert.equal(notes.searchNotes(all, 'బియ్యం').length, 1);
  assert.equal(notes.searchNotes(all, '2').length, 2);
  assert.equal(notes.searchNotes(all, 'sugar milk').length, 0);       // every word must match
});

test('grouped by the shopkeeper\'s own day, newest first: today / yesterday / older', () => {
  const now = new Date(2026, 11, 1, 9, 30);                            // 1 Dec 2026, 9:30 AM local
  const at = (y, m, d, hh, mm) => new Date(y, m, d, hh, mm).toISOString();
  const list = [
    { id: '1', text: 'old', createdAt: at(2026, 10, 28, 18, 0) },
    { id: '2', text: 'yesterday late', createdAt: at(2026, 10, 30, 23, 59) },
    { id: '3', text: 'today early', createdAt: at(2026, 11, 1, 0, 1) },
    { id: '4', text: 'today', createdAt: at(2026, 11, 1, 8, 15) },
    { id: '5', text: 'yesterday', createdAt: at(2026, 10, 30, 7, 0) },
  ];
  const g = notes.groupByDay(list, now);
  assert.deepEqual(g.map((x) => x.kind), ['today', 'yesterday', 'date']);
  assert.deepEqual(g[0].items.map((n) => n.id), ['4', '3']);          // newest first inside a day
  assert.deepEqual(g[1].items.map((n) => n.id), ['2', '5']);
  assert.equal(g[2].date, '2026-11-28');
  assert.equal(notes.dayLabel('2026-11-28'), '28/11/2026');
});

test('time shows on a 12-hour clock', () => {
  assert.equal(notes.timeLabel(new Date(2026, 11, 1, 21, 5).toISOString()), '9:05 PM');
  assert.equal(notes.timeLabel(new Date(2026, 11, 1, 0, 7).toISOString()), '12:07 AM');
  assert.equal(notes.timeLabel(new Date(2026, 11, 1, 12, 0).toISOString()), '12:00 PM');
  assert.equal(notes.timeLabel('garbage'), '');
});

test('notes travel in a backup and an old backup without notes still restores', async () => {
  notes.addNote({ text: 'సరుకు తెప్పించాలి' });
  await tick();
  const b = await backup.createBackup('all');
  assert.equal(b.data.settings.notes.length, 1);
  assert.ok(backup.parseBackup(backup.serializeBackup(b)).ok);
  const old = { app: backup.BACKUP_APP, schemaVersion: 1, exportedAt: 'x', scope: 'all', data: { products: [], bills: [], settings: {} } };
  assert.ok(backup.validateBackup(old).ok);
});
