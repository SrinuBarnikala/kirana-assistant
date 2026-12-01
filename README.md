# కిరాణా సహాయకుడు · Telugu Kirana Assistant

A simple, offline-first mobile web app (PWA) for small Indian kirana shops, with the interface in Telugu.

- **Products & prices** – items sold by the kilo, litre, piece, fixed-price packet, or in several package sizes that each keep their own price.
- **Two-way calculator** – ₹ → quantity (₹40 of toor dal = 250 g) and quantity → ₹.
- **Customer billing** – pick items from a list, enter a quantity *or* an amount in rupees (with quick-pick buttons), live totals, and a payment panel that shows the change to return.
- **Restock list (కొనుగోలు tab)** – register items that are about to run out (urad dal 5 kg, soaps 12, eggs 30 …). Each product can carry a **cost price** (కొన్న ధర, optional) next to its selling price. The list shows what you have to **pay** (cost prices), what the stock is **worth** (selling prices) and the **profit**. Cost prices are used *only* here; bills, the calculator and the list bill always use selling prices. Items with no cost price are flagged and left out of the totals. Things bought in **bundles** (surf ×12, milk box ×22) get a bundle size and the cost price is the price of one bundle; you can then register "3 bundles" or "5 single packets" and the cost is exact. Selling stays per packet. While shopping, tick each item as bought (totals show *bought* vs *still to pay*), and if the wholesaler's price today differs, enter the actual price for that row; the app shows the change (↑ dearer / ↓ cheaper) and asks whether to save it as the new cost price.
- **Notes (notepad icon, top left)** – jot down anything about the shop ("only 2 kg rice left", "sugar runs out in 2 days"). Type, or tap the mic on the phone keyboard (Gboard) and speak in any language. Each note gets its date and time; notes can be edited, ticked off, searched and deleted (with undo). Works offline.
- **Bill history** – finished bills are saved and can be reviewed.
- **Backup & restore** – export everything to a JSON file (share it on WhatsApp) and restore it on a new phone, with a safety snapshot and "undo restore".
- **Offline, private** – all data stays on the device (IndexedDB). No backend, no accounts, no tracking.

Plain HTML, CSS and JavaScript (ES modules) · IndexedDB · service worker · no runtime dependencies · no build step.
All money is handled as integer paise and quantities as scaled integers, so there are no floating-point errors.

## Project structure

```
index.html  manifest.json  sw.js
netlify.toml  vercel.json            hosting headers (optional)
css/    base · layout · components · responsive
js/     app · storage · products · pricing · calculator · billing · restock · notes · backup · utils · ui · icons
        views/  products-view · calculator-view · bill-view · restock-view · notes-view · settings-view
assets/icons/                        PWA icons
tests/                               node:test suites (+ mobile-frame.html phone-size preview helper)
tools/make-icons.py                  dev-only icon generator (needs Pillow)
```

Responsibilities are kept apart: `pricing.js` (all maths) · `storage.js` (IndexedDB) · `products.js` · `billing.js` · `calculator.js` · `backup.js` · `views/*` (UI only).

## Run locally

Service workers and IndexedDB need `http://localhost`, not a `file://` page:

```
python -m http.server 8765
```

then open <http://localhost:8765>. To preview phone-size, open Chrome DevTools → device toolbar.

## Tests

```
npm test
```

Needs Node 20+ and installs nothing. Covers pricing (weight, volume, pieces, packages, mixed bill, change/short), the rupees-to-quantity logic, billing, products & persistence (with an in-memory IndexedDB double, including rollback), backup/restore (validation, versions, failed-restore safety, merge, undo), and a structure check that every import, cached file and manifest icon exists.

## Deploy (static hosting, HTTPS required for install)

- **Netlify** – drag the project files (not `tests/` or `tools/`) onto <https://app.netlify.com/drop>.
- **Vercel** – from the folder containing the app files: `npx vercel --prod`.
- After any change, bump `CACHE_VERSION` in `sw.js`. A new version appears the second time the app is opened.

## Install on Android

Open the site in Chrome (online, twice) → ⋮ menu → **Install app**. Afterwards it opens offline.

## Backup / restore

⚙ (top right) → **బ్యాకప్ ఫైల్ డౌన్‌లోడ్** or **WhatsApp కు పంపండి**. On a new phone: install the app → ⚙ → **బ్యాకప్ ఫైల్ ఎంచుకోండి** → choose the file → confirm. The previous data is saved first and can be restored with **చివరి రీస్టోర్ వెనక్కి తీసుకో**.

Data is stored per web address, so moving the app to a new address starts empty until you restore a backup.

## Browser support

Android Chrome (and other Chromium browsers) are the target. IndexedDB and service workers are required; private/incognito windows may block storage, in which case the app shows a clear message.
