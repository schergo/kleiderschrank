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
      s.className = 'slide';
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
    t.className = 'tile';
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
    col.className = 'collage n' + Math.min(4, Math.max(1, items.length));
    col.setAttribute('aria-label', 'Outfit anziehen');
    items.slice(0, 4).forEach((it) => { const img = document.createElement('img'); img.src = imgUrl(it); img.alt = ''; col.appendChild(img); });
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
let draftUrl = '';

function openItemSheet(item, presetCat) {
  state.editing = item || null;
  state.draft = {
    blob: null,
    cat: item ? item.cat : (presetCat || (state.view === 'closet' && state.filter !== 'alle' ? state.filter : lastCat)),
    color: item ? item.color || '' : '',
  };
  $('#itemSheetTitle').textContent = item ? 'Teil bearbeiten' : 'Neues Teil';
  $('#nameInput').value = item ? item.name || '' : '';
  $('#deleteItemBtn').hidden = !item;
  $('#photoInput').value = '';
  setPreview(item ? imgUrl(item) : '');
  renderCatChips(); renderColorChips();
  openSheet('#itemSheet');
}

function setPreview(src) {
  const img = $('#photoPreview');
  img.hidden = !src;
  if (src) img.src = src; else img.removeAttribute('src');
  $('#photoHint').hidden = !!src;
  $('#photoPick').classList.toggle('has-photo', !!src);
}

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

// Foto verkleinern: längste Seite höchstens MAX_SIDE Pixel, als JPEG speichern
async function shrinkPhoto(file) {
  const src = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const w0 = img.naturalWidth, h0 = img.naturalHeight;
    const f = Math.min(1, MAX_SIDE / Math.max(w0, h0));
    const w = Math.round(w0 * f), h = Math.round(h0 * f);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#1e2128';             // durchsichtige PNGs bekommen den Kartenhintergrund
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', JPEG_QUALITY));
    if (!blob) throw new Error('Bild konnte nicht umgewandelt werden');
    return blob;
  } finally {
    URL.revokeObjectURL(src);
  }
}

$('#photoInput').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  $('#photoHint').innerHTML = '<span class="spinner"></span><br>Foto wird vorbereitet …';
  try {
    const blob = await shrinkPhoto(file);
    state.draft.blob = blob;
    if (draftUrl) URL.revokeObjectURL(draftUrl);
    draftUrl = URL.createObjectURL(blob);
    setPreview(draftUrl);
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
  if (!editing && !d.blob) { toast('Bitte zuerst ein Foto auswählen.'); return; }
  if (!d.cat) { toast('Bitte eine Kategorie wählen.'); return; }
  const now = Date.now();
  const item = editing ? Object.assign({}, editing) : { id: uid(), created: now };
  item.cat = d.cat;
  item.name = $('#nameInput').value.trim();
  item.color = d.color;
  if (d.blob) item.blob = d.blob;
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

/* ---------- Outfit speichern ---------- */
$('#saveOutfitBtn').addEventListener('click', () => {
  const pick = currentOutfit();
  const ids = Object.values(pick);
  if (!ids.length) { toast('Schalte mindestens eine Reihe mit Kleidung an.'); return; }
  const prev = $('#outfitPreview');
  prev.textContent = '';
  ids.forEach((id) => {
    const it = state.items.find((i) => i.id === id);
    const img = document.createElement('img'); img.src = imgUrl(it); img.alt = ''; prev.appendChild(img);
  });
  $('#outfitName').value = '';
  openSheet('#outfitSheet');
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

$('#exportBtn').addEventListener('click', async () => {
  const items = [];
  for (const it of state.items) {
    const copy = Object.assign({}, it);
    copy.image = await blobToDataUrl(it.blob);
    delete copy.blob;
    items.push(copy);
  }
  const data = JSON.stringify({ app: 'kleiderschrank', version: 1, exported: Date.now(), items, outfits: state.outfits });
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
      if (!it.id || !it.cat || !it.image || !catById(it.cat)) continue;
      const blob = await (await fetch(it.image)).blob();
      const item = Object.assign({}, it, { blob });
      delete item.image;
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
