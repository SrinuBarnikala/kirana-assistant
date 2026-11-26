// Guards against "works on my machine" crashes: every file the app references must exist.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const exists = (p) => fs.existsSync(path.join(root, p));
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

function walk(dir) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name).split(path.sep).join('/')]));
}

test('every relative import in js/ resolves to an existing file, and named imports exist', () => {
  for (const file of walk('js').filter((f) => f.endsWith('.js'))) {
    const src = read(file);
    for (const m of src.matchAll(/import\s+(?:\*\s+as\s+\w+|\{([^}]*)\}|\w+)\s+from\s+'(\.[^']+)'/g)) {
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), m[2]));
      assert.ok(exists(target), `${file} imports missing file ${m[2]}`);
      if (m[1]) {
        const targetSrc = read(target);
        for (const name of m[1].split(',').map((s) => s.trim().split(/\s+as\s+/)[0]).filter(Boolean)) {
          const ok = new RegExp(String.raw`export\s+(?:async\s+)?(?:function|const|let|class)\s+${name}\b|export\s*\{[^}]*\b${name}\b`).test(targetSrc);
          assert.ok(ok, `${file} imports "${name}" which ${target} does not export`);
        }
      }
    }
  }
});

test('service worker pre-cache list matches real files (offline would break otherwise)', () => {
  const sw = read('sw.js');
  const shell = [...sw.matchAll(/^\s+'([^']+)',$/gm)].map((m) => m[1]).filter((f) => f !== './');
  assert.ok(shell.length > 20);
  for (const f of shell) assert.ok(exists(f), `sw.js caches missing file ${f}`);
  // every app file must be cached, otherwise a screen could fail offline
  for (const f of [...walk('js'), ...walk('css')]) assert.ok(shell.includes(f), `${f} is not in the sw.js SHELL list`);
});

test('index.html and manifest.json reference existing files', () => {
  const html = read('index.html');
  for (const m of html.matchAll(/(?:href|src)="([^"#:]+)"/g)) assert.ok(exists(m[1]), `index.html references missing ${m[1]}`);
  const manifest = JSON.parse(read('manifest.json'));
  for (const icon of manifest.icons) assert.ok(exists(icon.src), `manifest icon missing: ${icon.src}`);
  assert.ok(manifest.start_url && manifest.name && manifest.display === 'standalone');
});

test('hosting configs are valid', () => {
  JSON.parse(read('vercel.json'));
  assert.ok(read('netlify.toml').includes('[build]'));
});
