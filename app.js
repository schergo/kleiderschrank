'use strict';
/* Digitaler Kleiderschrank – alles bleibt lokal im Browser (IndexedDB). */

/* ---------- Grunddaten ---------- */
const CATS = [ // Reihenfolge in der Outfit-Ansicht: von oben nach unten am Körper
  { id: 'jacke', name: 'Jacke', one: 'Jacke' },
  { id: 'pullover', name: 'Pullover', one: 'Pullover' },
  { id: 'tshirt', name: 'T-Shirt', one: 'T-Shirt' },
  { id: 'hose', name: 'Hose', one: 'Hose' },
  { id: 'schuhe', name: 'Schuhe', one: 'Schuhe' },
];
const CAT_PICK_ORDER = ['tshirt', 'pullover', 'hose', 'schuhe', 'jacke'];
const COLORS = [
  ['Schwarz', '#111216'], ['Weiß', '#f4f4f2'], ['Grau', '#8a8f98'], ['Navy', '#1f2a52'],
  ['Blau', '#3b6fd8'], ['Hellblau', '#8cc3ff'], ['Grün', '#3f9b5a'], ['Oliv', '#6b7240'],
  ['Beige', '#d9c7a3'], ['Braun', '#7a5236'], ['Rot', '#d63b3b'], ['Rosa', '#f2a6c0'],
  ['Lila', '#8e5bd6'], ['Gelb', '#f2cf3b'], ['Orange', '#f28a2e'],
  ['Bunt', 'conic-gradient(#f33,#fd3,#3d6,#39f,#a4f,#f33)'],
];
const svgIcon = (body, cls) => '<svg class="' + (cls || 'ico') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
const ICON_TRASH = svgIcon('<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/>');
const ICON_CAMERA = svgIcon('<path d="M4 8.5A2.5 2.5 0 0 1 6.5 6H8l1.5-2h5L16 6h1.5A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.5"/>', 'ico big');
const MAX_SIDE = 1000;      // längste Seite eines gespeicherten Fotos in Pixeln
const JPEG_QUALITY = 0.82;

const $ = (sel) => document.querySelector(sel);
const catById = (id) => CATS.find((c) => c.id === id);
const colorHex = (name) => (COLORS.find((c) => c[0] === name) || [])[1];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/* ---------- IndexedDB ---------- */
const DB = {
  db: null,
  open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('kleiderschrank', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('items')) db.createObjectStore('items', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('outfits')) db.createObjectStore('outfits', { keyPath: 'id' });
      };
      req.onsuccess = () => { this.db = req.result; resolve(); };
      req.onerror = () => reject(req.error);
    });
  },
  run(store, mode, fn) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      tx.oncomplete = () => resolve(req && req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Abgebrochen'));
    });
  },
  all(store) { return this.run(store, 'readonly', (s) => s.getAll()); },
  put(store, obj) { return this.run(store, 'readwrite', (s) => s.put(obj)); },
  del(store, id) { return this.run(store, 'readwrite', (s) => s.delete(id)); },
};

/* ---------- Zustand ---------- */
const state = {
  items: [],
  outfits: [],
  view: 'outfit',
  filter: 'alle',
  current: {},   // Kategorie -> Index in der Reihe
  rowsOn: loadRowsOn(),
  editing: null, // Teil, das gerade bearbeitet wird
  draft: null,   // { blob, cat, color }
};
const urls = new Map(); // Teil-ID -> Objekt-URL für das Foto

function loadRowsOn() {
  try {
    const saved = JSON.parse(localStorage.getItem('rowsOn'));
    if (saved && typeof saved === 'object') return saved;
  } catch (e) { /* nichts */ }
  return { jacke: false, pullover: true, tshirt: true, hose: true, schuhe: true };
}
function saveRowsOn() { localStorage.setItem('rowsOn', JSON.stringify(state.rowsOn)); }

function imgUrl(item) {
  if (!item) return '';
  let u = urls.get(item.id);
  if (!u || u.blob !== item.blob) {
    if (u) URL.revokeObjectURL(u.url);
    u = { url: URL.createObjectURL(item.blob), blob: item.blob };
    urls.set(item.id, u);
  }
  return u.url;
}
function forgetUrl(id) {
  const u = urls.get(id);
  if (u) { URL.revokeObjectURL(u.url); urls.delete(id); }
}

function itemsOf(cat) {
  return state.items.filter((i) => i.cat === cat).sort((a, b) => b.created - a.created);
}
function itemLabel(item) {
  return item.name || [catById(item.cat).one, item.color].filter(Boolean).join(' · ');
}

/* ---------- Hinweise ---------- */
let toastTimer = 0;
function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2200);
}

/* ---------- Ansichten wechseln ---------- */
const TITLES = { outfit: 'Outfit', closet: 'Schrank', saved: 'Outfits' };
function showView(view) {
  state.view = view;
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('is-active', v.id === 'view-' + view));
  document.querySelectorAll('.tab[data-view]').forEach((t) => t.classList.toggle('is-active', t.dataset.view === view));
  $('#title').textContent = TITLES[view];
  render();
}

function render() {
  const n = state.items.length;
  $('#topSub').textContent = n === 1 ? '1 Teil' : n + ' Teile';
  if (state.view === 'outfit') renderRows();
  if (state.view === 'closet') renderCloset();
  if (state.view === 'saved') renderSaved();
}

/* ---------- Outfit-Ansicht ---------- */
function renderRows() {
  const rows = $('#rows');
  const empty = state.items.length === 0;
  $('#outfitEmpty').hidden = !empty;
  rows.hidden = empty;
  document.querySelector('.outfit-bar').hidden = empty;
  if (empty) return;

  rows.textContent = '';
  for (const cat of CATS) {
    const list = itemsOf(cat.id);
    const on = state.rowsOn[cat.id] !== false;
    const row = document.createElement('div');
    row.className = 'row' + (on ? '' : ' is-off');
    row.dataset.cat = cat.id;

    const head = document.createElement('div');
    head.className = 'row-head';
    const b = document.createElement('b'); b.textContent = cat.name; head.appendChild(b);
    const tog = document.createElement('button');
    tog.className = 'row-toggle';
    tog.textContent = on ? 'ausblenden' : 'einblenden';
    tog.setAttribute('aria-label', cat.name + (on ? ' ausblenden' : ' einblenden'));
    tog.addEventListener('click', () => {
      state.rowsOn[cat.id] = !on; saveRowsOn(); renderRows();
    });
    head.appendChild(tog);
    const count = document.createElement('span'); count.className = 'row-count'; head.appendChild(count);
    row.appendChild(head);

    const strip = document.createElement('div');
    strip.className = 'strip';
    if (!list.length) {
      const s = document.createElement('button');
      s.className = 'slide empty-slide';
      s.textContent = 'Noch keine ' + cat.name + ' – tippe hier zum Hinzufügen';
      s.addEventListener('click', () => openItemSheet(null, cat.id));
      strip.appendChild(s);
    }
    for (const item of list) {
      const s = document.createElement('div');
      s.className = 'slide' + (item.cutout ? ' is-cut' : '');
      s.dataset.id = item.id;
      const img = document.createElement('img');
      img.src = imgUrl(item); img.alt = itemLabel(item); img.decoding = 'async';
      s.appendChild(img);
      if (item.name || item.color) {
        const l = document.createElement('span'); l.className = 'slide-label'; l.textContent = itemLabel(item);
        s.appendChild(l);
      }
      strip.appendChild(s);
    }
    row.appendChild(strip);
    rows.appendChild(row);

    if (list.length) {
      const idx = Math.min(state.current[cat.id] || 0, list.length - 1);
      state.current[cat.id] = idx;
      requestAnimationFrame(() => { sizeStrip(strip); scrollToIndex(strip, idx, false); });
      let t = 0;
      strip.addEventListener('scroll', () => {
        clearTimeout(t);
        t = setTimeout(() => onStripSettled(row, strip, list), 70);
      }, { passive: true });
    }
    markCurrent(row, list);
  }
}

// Karten etwa im Hochformat, so groß wie die Reihe hoch ist
function sizeStrip(strip) {
  const w = Math.min(strip.clientWidth * 0.72, strip.clientHeight * 0.9);
  if (w > 0) strip.style.setProperty('--sw', Math.round(w) + 'px');
  strip.classList.toggle('is-small', w < 120);
}

function scrollToIndex(strip, idx, smooth) {
  const s = strip.children[idx];
  if (!s) return;
  const left = s.offsetLeft - (strip.clientWidth - s.clientWidth) / 2;
  strip.scrollTo({ left, behavior: smooth ? 'smooth' : 'auto' });
}

function onStripSettled(row, strip, list) {
  const mid = strip.scrollLeft + strip.clientWidth / 2;
  let best = 0, bd = Infinity;
  Array.from(strip.children).forEach((s, i) => {
    const d = Math.abs(s.offsetLeft + s.clientWidth / 2 - mid);
    if (d < bd) { bd = d; best = i; }
  });
  state.current[row.dataset.cat] = best;
  markCurrent(row, list);
}

function markCurrent(row, list) {
  const idx = state.current[row.dataset.cat] || 0;
  const strip = row.querySelector('.strip');
  Array.from(strip.children).forEach((s, i) => s.classList.toggle('is-current', i === idx));
  row.querySelector('.row-count').textContent = list.length ? (idx + 1) + ' / ' + list.length : '';
}

function currentOutfit() {
  const pick = {};
  for (const cat of CATS) {
    if (state.rowsOn[cat.id] === false) continue;
    const list = itemsOf(cat.id);
    if (!list.length) continue;
    pick[cat.id] = list[Math.min(state.current[cat.id] || 0, list.length - 1)].id;
  }
  return pick;
}

function randomOutfit() {
  let changed = 0;
  document.querySelectorAll('#rows .row').forEach((row) => {
    const cat = row.dataset.cat;
    if (state.rowsOn[cat] === false) return;
    const list = itemsOf(cat);
    if (list.length < 2) return;
    let idx;
    do { idx = Math.floor(Math.random() * list.length); } while (idx === state.current[cat]);
    state.current[cat] = idx;
    scrollToIndex(row.querySelector('.strip'), idx, true);
    markCurrent(row, list);
    changed++;
  });
  if (!changed) toast('Für den Zufall brauchst du mindestens 2 Teile in einer Reihe.');
  if (navigator.vibrate) navigator.vibrate(15);
}

/* ---------- Schrank ---------- */
function renderCloset() {
  const filter = $('#closetFilter');
  filter.textContent = '';
  const mkChip = (id, label) => {
    const c = document.createElement('button');
    c.className = 'chip' + (state.filter === id ? ' is-on' : '');
    c.textContent = label;
    c.addEventListener('click', () => { state.filter = id; renderCloset(); });
    filter.appendChild(c);
  };
  mkChip('alle', 'Alle · ' + state.items.length);
  for (const id of CAT_PICK_ORDER) mkChip(id, catById(id).name + ' · ' + itemsOf(id).length);

  const grid = $('#closetGrid');
  grid.textContent = '';
  const order = CAT_PICK_ORDER;
  const list = state.items
    .filter((i) => state.filter === 'alle' || i.cat === state.filter)
    .sort((a, b) => order.indexOf(a.cat) - order.indexOf(b.cat) || b.created - a.created);
  $('#closetEmpty').hidden = list.length > 0;
  for (const item of list) {
    const t = document.createElement('button');
    t.className = 'tile' + (item.cutout ? ' is-cut' : '');
    const img = document.createElement('img'); img.src = imgUrl(item); img.alt = ''; img.loading = 'lazy';
    t.appendChild(img);
    const info = document.createElement('div'); info.className = 'tile-info';
    if (item.color) {
      const d = document.createElement('span'); d.className = 'dot'; d.style.background = colorHex(item.color) || '#888';
      info.appendChild(d);
    }
    const n = document.createElement('span'); n.textContent = item.name || catById(item.cat).one; info.appendChild(n);
    t.appendChild(info);
    t.addEventListener('click', () => openItemSheet(item));
    grid.appendChild(t);
  }
}

/* ---------- Gespeicherte Outfits ---------- */
function renderSaved() {
  const box = $('#savedList');
  box.textContent = '';
  const list = state.outfits.slice().sort((a, b) => b.created - a.created);
  $('#savedEmpty').hidden = list.length > 0;
  for (const o of list) {
    const items = CATS.map((c) => o.items[c.id]).filter(Boolean)
      .map((id) => state.items.find((i) => i.id === id)).filter(Boolean);
    const card = document.createElement('div');
    card.className = 'saved-card';
    const col = document.createElement('button');
    col.className = 'saved-look';
    col.setAttribute('aria-label', 'Outfit anziehen');
    const look = document.createElement('img'); look.alt = '';
    col.appendChild(look);
    savedLook(o).then((url) => { if (url) look.src = url; });
    col.addEventListener('click', () => loadOutfit(o));
    card.appendChild(col);
    const meta = document.createElement('div'); meta.className = 'saved-meta';
    const txt = document.createElement('div');
    const b = document.createElement('b'); b.textContent = o.name; txt.appendChild(b);
    const sm = document.createElement('small');
    sm.textContent = items.length + (items.length === 1 ? ' Teil · ' : ' Teile · ') + new Date(o.created).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' });
    txt.appendChild(sm);
    meta.appendChild(txt);
    const del = document.createElement('button'); del.className = 'saved-del'; del.innerHTML = ICON_TRASH; del.setAttribute('aria-label', 'Outfit löschen');
    del.addEventListener('click', () => confirmAction('„' + o.name + '“ löschen?', async () => {
      await DB.del('outfits', o.id);
      state.outfits = state.outfits.filter((x) => x.id !== o.id);
      renderSaved(); toast('Outfit gelöscht');
    }));
    meta.appendChild(del);
    card.appendChild(meta);
    box.appendChild(card);
  }
}

// Outfit-Bilder für die Übersicht (zwischengespeichert)
const lookCache = new Map();
async function savedLook(o) {
  const key = Object.values(o.items).map((id) => {
    const it = state.items.find((i) => i.id === id);
    return it ? id + ':' + (it.updated || 0) : '-';
  }).join('|');
  const c = lookCache.get(o.id);
  if (c && c.key === key) return c.url;
  try {
    const canvas = await composeOutfit(o.items, { width: 480 });
    const url = URL.createObjectURL(await canvasBlob(canvas, 'image/jpeg', 0.85));
    if (c) URL.revokeObjectURL(c.url);
    lookCache.set(o.id, { key, url });
    return url;
  } catch (e) { console.error(e); return ''; }
}

function loadOutfit(o) {
  let missing = 0;
  for (const cat of CATS) {
    const id = o.items[cat.id];
    if (!id) { state.rowsOn[cat.id] = false; continue; }
    const list = itemsOf(cat.id);
    const idx = list.findIndex((i) => i.id === id);
    if (idx < 0) { missing++; state.rowsOn[cat.id] = false; continue; }
    state.rowsOn[cat.id] = true;
    state.current[cat.id] = idx;
  }
  saveRowsOn();
  showView('outfit');
  if (missing) toast(missing === 1 ? '1 Teil aus diesem Outfit wurde gelöscht.' : missing + ' Teile aus diesem Outfit wurden gelöscht.');
}

/* ---------- Sheets ---------- */
function openSheet(id) { $(id).hidden = false; }
function closeSheet(el) { el.hidden = true; }
document.addEventListener('click', (e) => {
  const c = e.target.closest('[data-close]');
  if (c) closeSheet(c.closest('.sheet'));
});

let confirmFn = null;
function confirmAction(text, fn) {
  $('#confirmText').textContent = text;
  confirmFn = fn;
  openSheet('#confirmSheet');
}
$('#confirmOk').addEventListener('click', async () => {
  closeSheet($('#confirmSheet'));
  if (confirmFn) { const f = confirmFn; confirmFn = null; await f(); }
});

/* ---------- Teil hinzufügen / bearbeiten ---------- */
let lastCat = localStorage.getItem('lastCat') || '';
let previewUrl = '';
let cutJob = 0; // zählt Freistell-Aufträge, damit alte Ergebnisse ignoriert werden

function wantsCut() { return localStorage.getItem('autoCut') !== 'nein'; }

function openItemSheet(item, presetCat) {
  state.editing = item || null;
  state.draft = {
    orig: item ? (item.orig || item.blob) : null,   // Original-Foto (JPEG)
    cut: item ? item.cut || null : null,             // freigestelltes Bild (PNG)
    useCut: item ? !!item.cutout : wantsCut(),
    changed: false,
    busy: false,
    cat: item ? item.cat : (presetCat || (state.view === 'closet' && state.filter !== 'alle' ? state.filter : lastCat)),
    color: item ? item.color || '' : '',
  };
  cutJob++;
  $('#itemSheetTitle').textContent = item ? 'Teil bearbeiten' : 'Neues Teil';
  $('#nameInput').value = item ? item.name || '' : '';
  $('#deleteItemBtn').hidden = !item;
  $('#photoInput').value = '';
  $('#cutToggle').checked = state.draft.useCut;
  showDraftPhoto();
  setCutStatus('');
  renderCatChips(); renderColorChips();
  openSheet('#itemSheet');
}

function showDraftPhoto() {
  const d = state.draft;
  const blob = d.useCut && d.cut ? d.cut : d.orig;
  if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = ''; }
  if (blob) previewUrl = URL.createObjectURL(blob);
  setPreview(previewUrl, d.useCut && !!d.cut);
  $('#cutRow').hidden = !d.orig;
}

function setPreview(src, isCut) {
  const img = $('#photoPreview');
  img.hidden = !src;
  if (src) img.src = src; else img.removeAttribute('src');
  $('#photoHint').hidden = !!src;
  $('#photoPick').classList.toggle('has-photo', !!src);
  $('#photoPick').classList.toggle('is-cut', !!isCut);
}

function setCutStatus(text, busy) {
  $('#cutStatus').textContent = text || 'Lässt das Teil alleine dastehen';
  $('#cutRow').classList.toggle('is-busy', !!busy);
  $('#saveItemBtn').disabled = !!busy;
  $('#saveItemBtn').textContent = busy ? 'Einen Moment …' : 'Speichern';
}

// Startet das Freistellen für das aktuelle Foto (falls gewünscht und noch nicht gemacht)
async function runCut() {
  const d = state.draft;
  if (!d.useCut || d.cut || !d.orig || d.busy) { showDraftPhoto(); return; }
  const job = ++cutJob;
  d.busy = true;
  setCutStatus(localStorage.getItem('bgrLoaded') ? 'Hintergrund wird entfernt …' : 'KI wird geladen (nur beim 1. Mal, ca. 55 MB) …', true);
  $('#photoPick').classList.add('is-working');
  try {
    const cut = await cutOut(d.orig, (stage, pct) => {
      if (job !== cutJob) return;
      if (stage === 'load') setCutStatus('KI wird geladen … ' + pct + ' %', true);
      else setCutStatus('Hintergrund wird entfernt …', true);
    });
    localStorage.setItem('bgrLoaded', '1');
    if (job !== cutJob) return;
    d.cut = cut; d.changed = true;
    setCutStatus('Fertig – Hintergrund entfernt ✓');
  } catch (err) {
    console.error(err);
    if (job !== cutJob) return;
    d.useCut = false; $('#cutToggle').checked = false;
    setCutStatus('Hat nicht geklappt – Original wird benutzt');
  } finally {
    if (job === cutJob) { d.busy = false; $('#photoPick').classList.remove('is-working'); $('#saveItemBtn').disabled = false; $('#saveItemBtn').textContent = 'Speichern'; }
    if (job === cutJob) showDraftPhoto();
  }
}

$('#cutToggle').addEventListener('change', (e) => {
  const d = state.draft;
  d.useCut = e.target.checked; d.changed = true;
  localStorage.setItem('autoCut', d.useCut ? 'ja' : 'nein');
  if (d.useCut) runCut(); else { cutJob++; d.busy = false; $('#photoPick').classList.remove('is-working'); setCutStatus(''); showDraftPhoto(); }
});

function renderCatChips() {
  const box = $('#catChips');
  box.textContent = '';
  for (const id of CAT_PICK_ORDER) {
    const c = document.createElement('button');
    c.type = 'button';
    c.className = 'chip' + (state.draft.cat === id ? ' is-on' : '');
    c.textContent = catById(id).name;
    c.addEventListener('click', () => { state.draft.cat = id; renderCatChips(); });
    box.appendChild(c);
  }
}

function renderColorChips() {
  const box = $('#colorChips');
  box.textContent = '';
  const none = document.createElement('button');
  none.type = 'button';
  none.className = 'color none' + (!state.draft.color ? ' is-on' : '');
  none.textContent = '∅'; none.title = 'Keine Farbe'; none.setAttribute('aria-label', 'Keine Farbe');
  none.addEventListener('click', () => { state.draft.color = ''; renderColorChips(); });
  box.appendChild(none);
  for (const [name, hex] of COLORS) {
    const c = document.createElement('button');
    c.type = 'button';
    c.className = 'color' + (state.draft.color === name ? ' is-on' : '');
    c.style.background = hex;
    c.title = name; c.setAttribute('aria-label', name);
    c.addEventListener('click', () => { state.draft.color = name; renderColorChips(); });
    box.appendChild(c);
  }
}

function loadImage(blob) {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.src = url;
  return img.decode().then(() => { img._url = url; return img; }, (e) => { URL.revokeObjectURL(url); throw e; });
}
function freeImage(img) { if (img && img._url) URL.revokeObjectURL(img._url); }
function canvasBlob(canvas, type, q) {
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Bild konnte nicht erstellt werden'))), type, q));
}

// Foto verkleinern: längste Seite höchstens MAX_SIDE Pixel, als JPEG speichern
async function shrinkPhoto(file) {
  const img = await loadImage(file);
  try {
    const w0 = img.naturalWidth, h0 = img.naturalHeight;
    const f = Math.min(1, MAX_SIDE / Math.max(w0, h0));
    const w = Math.round(w0 * f), h = Math.round(h0 * f);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    return await canvasBlob(canvas, 'image/jpeg', JPEG_QUALITY);
  } finally {
    freeImage(img);
  }
}

/* ---------- Hintergrund entfernen (KI läuft direkt auf dem Handy) ---------- */
let bgrModule = null;
async function cutOut(blob, onProgress) {
  if (!bgrModule) bgrModule = await import('./vendor/bgr.js');
  const out = await bgrModule.removeBackground(blob, {
    publicPath: new URL('bgr-data/', location.href).href,
    model: 'small',
    output: { format: 'image/png' },
    progress: (key, cur, total) => {
      if (key.startsWith('fetch:') && total) onProgress('load', Math.round((cur / total) * 100));
      else if (key.startsWith('compute')) onProgress('compute', 0);
    },
  });
  return trimAlpha(out);
}

// Durchsichtigen Rand abschneiden, damit das Teil das Bild ausfüllt
async function trimAlpha(blob) {
  const img = await loadImage(blob);
  try {
    const W = img.naturalWidth, H = img.naturalHeight;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, W, H).data;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y += 2) {
      for (let x = 0; x < W; x += 2) {
        if (data[(y * W + x) * 4 + 3] > 40) {
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < 0) throw new Error('Nichts gefunden');
    const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.04);
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
    x1 = Math.min(W - 1, x1 + pad); y1 = Math.min(H - 1, y1 + pad);
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
    const out = document.createElement('canvas'); out.width = cw; out.height = ch;
    out.getContext('2d').drawImage(c, x0, y0, cw, ch, 0, 0, cw, ch);
    return await canvasBlob(out, 'image/png');
  } finally {
    freeImage(img);
  }
}

$('#photoInput').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const d = state.draft;
  $('#photoHint').innerHTML = '<span class="spinner"></span><br>Foto wird vorbereitet …';
  try {
    d.orig = await shrinkPhoto(file);
    d.cut = null; d.changed = true; d.busy = false;
    cutJob++;
    showDraftPhoto();
    runCut();
  } catch (err) {
    console.error(err);
    toast('Dieses Foto konnte nicht gelesen werden.');
  } finally {
    $('#photoHint').innerHTML = ICON_CAMERA + '<br>Foto aufnehmen oder auswählen';
  }
});

$('#itemForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const d = state.draft;
  const editing = state.editing;
  if (d.busy) return;
  if (!d.orig) { toast('Bitte zuerst ein Foto auswählen.'); return; }
  if (!d.cat) { toast('Bitte eine Kategorie wählen.'); return; }
  const now = Date.now();
  const item = editing ? Object.assign({}, editing) : { id: uid(), created: now };
  item.cat = d.cat;
  item.name = $('#nameInput').value.trim();
  item.color = d.color;
  item.orig = d.orig;
  item.cut = d.cut || null;
  item.cutout = !!(d.useCut && d.cut);
  item.blob = item.cutout ? item.cut : item.orig;
  item.updated = now;
  try {
    await DB.put('items', item);
  } catch (err) {
    console.error(err);
    toast('Speichern hat nicht geklappt – ist der Speicher voll?');
    return;
  }
  const i = state.items.findIndex((x) => x.id === item.id);
  if (i >= 0) state.items[i] = item; else state.items.push(item);
  if (!editing) {
    lastCat = d.cat; localStorage.setItem('lastCat', lastCat);
    state.current[d.cat] = 0; // neues Teil steht vorne in der Reihe
    state.rowsOn[d.cat] = true; saveRowsOn();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  }
  closeSheet($('#itemSheet'));
  render();
  toast(editing ? 'Gespeichert' : catById(d.cat).one + ' hinzugefügt');
});

$('#deleteItemBtn').addEventListener('click', () => {
  const item = state.editing;
  if (!item) return;
  confirmAction('Dieses Teil wirklich löschen?', async () => {
    await DB.del('items', item.id);
    state.items = state.items.filter((x) => x.id !== item.id);
    forgetUrl(item.id);
    closeSheet($('#itemSheet'));
    render();
    toast('Gelöscht');
  });
});

/* ---------- Outfit als ein Bild ---------- */
const TOPS = ['jacke', 'pullover', 'tshirt'];

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

// Zeichnet ein Teil passend in eine Box (zentriert), freigestellte Teile mit Schatten
function drawPiece(ctx, img, cut, bx, by, bw, bh, alignBottom) {
  if (!cut) { bx += bw * 0.1; by += bh * 0.1; bw *= 0.8; bh *= 0.8; } // Fotos mit Hintergrund etwas kleiner
  const f = Math.min(bw / img.naturalWidth, bh / img.naturalHeight);
  const w = img.naturalWidth * f, h = img.naturalHeight * f;
  const x = bx + (bw - w) / 2;
  const y = alignBottom ? by + bh - h : by + (bh - h) / 2;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 16;
  if (cut) {
    ctx.drawImage(img, x, y, w, h);
  } else {
    roundRect(ctx, x, y, w, h, 34);
    ctx.fillStyle = '#0b1511'; ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.clip();
    ctx.drawImage(img, x, y, w, h);
  }
  ctx.restore();
}

let plantsPromise = null;
function plantImages() {
  if (!plantsPromise) {
    plantsPromise = Promise.all(['tl', 'tr', 'bl', 'br'].map((k) => {
      const img = new Image(); img.src = 'bg/' + k + '.svg';
      return img.decode().then(() => [k, img]);
    })).then(Object.fromEntries).catch((e) => { plantsPromise = null; throw e; });
  }
  return plantsPromise;
}

// Baut aus den gewählten Teilen ein Bild: Oberteile oben, Hose darunter, Schuhe unten – leicht überlappend
async function composeOutfit(pick, opts) {
  const W = (opts && opts.width) || 1080, H = Math.round(W * 1.25);
  const s = W / 1080;
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Hintergrund: Schwarz mit grünem Leuchten
  let g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#07110d'); g.addColorStop(1, '#030605');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const glow = (x, y, r, a) => {
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, 'rgba(44,110,80,' + a + ')'); rg.addColorStop(1, 'rgba(44,110,80,0)');
    ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
  };
  glow(W * 0.15, H * 0.05, W * 0.9, 0.3);
  glow(W * 0.95, H * 0.75, W * 0.8, 0.2);
  try {
    const pw = W * 0.62;
    const pl = await plantImages();
    ctx.drawImage(pl.tl, -pw * 0.12, -pw * 0.08, pw, pw);
    ctx.drawImage(pl.tr, W - pw * 0.88, -pw * 0.06, pw, pw);
    ctx.drawImage(pl.bl, -pw * 0.14, H - pw * 0.9, pw, pw);
    ctx.drawImage(pl.br, W - pw * 0.86, H - pw * 0.88, pw, pw);
  } catch (e) { /* ohne Pflanzen weiter */ }

  const items = {};
  for (const id of Object.keys(pick)) {
    const it = state.items.find((i) => i.id === pick[id]);
    if (it) items[id] = it;
  }
  const tops = TOPS.filter((c) => items[c]);
  const sections = [];
  if (tops.length) sections.push({ kind: 'tops', w: 1.0 });
  if (items.hose) sections.push({ kind: 'hose', w: 1.0 });
  if (items.schuhe) sections.push({ kind: 'schuhe', w: 0.42 });

  const top = 120 * s, bottom = 60 * s, ov = sections.length > 1 ? 0.14 : 0;
  const total = sections.reduce((a, b) => a + b.w, 0) - ov * (sections.length - 1);
  const unit = (H - top - bottom) / Math.max(total, 0.5);
  let y = top;
  for (const sec of sections) { sec.y = y; sec.h = sec.w * unit; y += (sec.w - ov) * unit; }

  const imgs = {};
  try {
    for (const c of Object.keys(items)) imgs[c] = await loadImage(items[c].blob);
    const sec = (k) => sections.find((x) => x.kind === k);
    // Reihenfolge: Hose, Schuhe, dann Oberteile darüber
    if (items.hose) { const q = sec('hose'); drawPiece(ctx, imgs.hose, items.hose.cutout, W * 0.2, q.y, W * 0.6, q.h, false); }
    if (items.schuhe) { const q = sec('schuhe'); drawPiece(ctx, imgs.schuhe, items.schuhe.cutout, W * 0.22, q.y, W * 0.56, q.h, true); }
    if (tops.length) {
      const q = sec('tops');
      const n = tops.length;
      const bw = W * (n === 1 ? 0.72 : n === 2 ? 0.6 : 0.52);
      const centers = n === 1 ? [0.5] : n === 2 ? [0.4, 0.6] : [0.33, 0.5, 0.67];
      tops.forEach((c, i) => drawPiece(ctx, imgs[c], items[c].cutout, W * centers[i] - bw / 2, q.y, bw, q.h, false));
    }
  } finally {
    Object.values(imgs).forEach(freeImage);
  }

  // Beschriftung
  ctx.fillStyle = '#4cc794';
  ctx.font = '700 ' + Math.round(26 * s) + 'px -apple-system, "SF Pro Text", Inter, sans-serif';
  ctx.fillText('OUTFIT', 60 * s, 72 * s);
  if (opts && opts.name) {
    ctx.fillStyle = '#eef5f1';
    ctx.font = '800 ' + Math.round(40 * s) + 'px -apple-system, "SF Pro Display", Inter, sans-serif';
    ctx.fillText(opts.name, 60 * s + ctx.measureText('OUTFIT').width + 150 * s, 74 * s);
  }
  return canvas;
}

let lookBlob = null, lookUrl = '';
async function showLook(pick, name) {
  $('#lookImg').hidden = true;
  $('#lookLoading').hidden = false;
  openSheet('#lookSheet');
  try {
    const canvas = await composeOutfit(pick, { name });
    lookBlob = await canvasBlob(canvas, 'image/jpeg', 0.92);
    if (lookUrl) URL.revokeObjectURL(lookUrl);
    lookUrl = URL.createObjectURL(lookBlob);
    $('#lookImg').src = lookUrl;
    $('#lookImg').hidden = false;
  } catch (err) {
    console.error(err);
    toast('Bild konnte nicht erstellt werden.');
  } finally {
    $('#lookLoading').hidden = true;
  }
}

$('#lookBtn').addEventListener('click', () => {
  const pick = currentOutfit();
  if (!Object.keys(pick).length) { toast('Schalte mindestens eine Reihe mit Kleidung an.'); return; }
  showLook(pick);
});

$('#lookShare').addEventListener('click', async () => {
  if (!lookBlob) return;
  const file = new File([lookBlob], 'outfit.jpg', { type: 'image/jpeg' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Mein Outfit' }); } catch (e) { /* abgebrochen */ }
  } else {
    const a = document.createElement('a');
    a.href = lookUrl; a.download = 'outfit.jpg';
    document.body.appendChild(a); a.click(); a.remove();
  }
});

/* ---------- Outfit speichern ---------- */
$('#saveOutfitBtn').addEventListener('click', async () => {
  const pick = currentOutfit();
  if (!Object.keys(pick).length) { toast('Schalte mindestens eine Reihe mit Kleidung an.'); return; }
  const prev = $('#outfitPreview');
  prev.textContent = '';
  $('#outfitName').value = '';
  openSheet('#outfitSheet');
  try {
    const canvas = await composeOutfit(pick, { width: 540 });
    const img = document.createElement('img');
    img.src = URL.createObjectURL(await canvasBlob(canvas, 'image/jpeg', 0.88));
    img.alt = 'Vorschau';
    prev.appendChild(img);
  } catch (err) { console.error(err); }
});

$('#outfitForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pick = currentOutfit();
  const name = $('#outfitName').value.trim() ||
    'Outfit vom ' + new Date().toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
  const o = { id: uid(), name, items: pick, created: Date.now() };
  await DB.put('outfits', o);
  state.outfits.push(o);
  closeSheet($('#outfitSheet'));
  toast('Outfit gespeichert');
});

$('#randomBtn').addEventListener('click', randomOutfit);

/* ---------- Menü: Sicherung ---------- */
async function openMenu() {
  openSheet('#menuSheet');
  let txt = state.items.length + ' Teile · ' + state.outfits.length + ' Outfits';
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      txt += ' · ' + (est.usage / 1048576).toFixed(1).replace('.', ',') + ' MB belegt';
    }
  } catch (e) { /* egal */ }
  $('#storageInfo').textContent = txt;
}

function blobToDataUrl(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
}

const BLOB_KEYS = ['blob', 'orig', 'cut'];

$('#exportBtn').addEventListener('click', async () => {
  const items = [];
  for (const it of state.items) {
    const copy = Object.assign({}, it);
    for (const k of BLOB_KEYS) {
      delete copy[k];
      if (it[k] instanceof Blob) copy[k + 'Data'] = await blobToDataUrl(it[k]);
    }
    items.push(copy);
  }
  const data = JSON.stringify({ app: 'kleiderschrank', version: 2, exported: Date.now(), items, outfits: state.outfits });
  const blob = new Blob([data], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'kleiderschrank-' + new Date().toISOString().slice(0, 10) + '.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
});

$('#importInput').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'kleiderschrank' || !Array.isArray(data.items)) throw new Error('Keine Sicherung');
    let n = 0;
    for (const it of data.items) {
      if (!it.id || !it.cat || !catById(it.cat)) continue;
      const item = Object.assign({}, it);
      if (item.image && !item.blobData) item.blobData = item.image; // alte Sicherungen
      delete item.image;
      for (const k of BLOB_KEYS) {
        if (item[k + 'Data']) item[k] = await (await fetch(item[k + 'Data'])).blob();
        delete item[k + 'Data'];
      }
      if (!item.blob) continue;
      await DB.put('items', item);
      n++;
    }
    for (const o of data.outfits || []) if (o.id && o.items) await DB.put('outfits', o);
    await loadAll();
    closeSheet($('#menuSheet'));
    render();
    toast(n + ' Teile wiederhergestellt');
  } catch (err) {
    console.error(err);
    toast('Diese Datei ist keine gültige Sicherung.');
  }
});

/* ---------- Start ---------- */
async function loadAll() {
  state.items = (await DB.all('items')) || [];
  state.outfits = (await DB.all('outfits')) || [];
}

document.querySelectorAll('.tab[data-view]').forEach((t) => t.addEventListener('click', () => showView(t.dataset.view)));
document.querySelectorAll('[data-action="add"]').forEach((b) => b.addEventListener('click', () => openItemSheet(null)));
$('#tabMenu').addEventListener('click', openMenu);
let resizeT = 0, lastW = window.innerWidth;
window.addEventListener('resize', () => {
  // nur bei echter Breitenänderung (z. B. Handy drehen) neu aufbauen, nicht bei der Tastatur
  if (window.innerWidth === lastW) return;
  lastW = window.innerWidth;
  clearTimeout(resizeT);
  resizeT = setTimeout(() => { if (state.view === 'outfit') renderRows(); }, 150);
});

(async function start() {
  try {
    await DB.open();
    await loadAll();
  } catch (err) {
    console.error(err);
    toast('Speicher nicht verfügbar – bist du im privaten Modus?');
  }
  render();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
  }
})();
