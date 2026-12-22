'use strict';
/* Digitaler Kleiderschrank – alles bleibt lokal im Browser (IndexedDB). */

/* ---------- Grunddaten ---------- */
const CATS = [ // von oben nach unten am Körper
  { id: 'muetze', name: 'Mütze', one: 'Mütze' },
  { id: 'jacke', name: 'Jacke', one: 'Jacke' },
  { id: 'pullover', name: 'Pullover', one: 'Pullover' },
  { id: 'tshirt', name: 'T-Shirt', one: 'T-Shirt' },
  { id: 'hose', name: 'Hose', one: 'Hose' },
  { id: 'schuhe', name: 'Schuhe', one: 'Schuhe' },
  { id: 'accessoire', name: 'Accessoire', one: 'Accessoire' },
];
const CAT_PICK_ORDER = ['tshirt', 'pullover', 'jacke', 'hose', 'schuhe', 'muetze', 'accessoire'];
const COLORS = [
  ['Schwarz', '#111216'], ['Weiß', '#f4f4f2'], ['Grau', '#8a8f98'], ['Navy', '#1f2a52'],
  ['Blau', '#3b6fd8'], ['Hellblau', '#8cc3ff'], ['Grün', '#3f9b5a'], ['Oliv', '#6b7240'],
  ['Beige', '#d9c7a3'], ['Braun', '#7a5236'], ['Rot', '#d63b3b'], ['Rosa', '#f2a6c0'],
  ['Lila', '#8e5bd6'], ['Gelb', '#f2cf3b'], ['Orange', '#f28a2e'],
  ['Bunt', 'conic-gradient(#f33,#fd3,#3d6,#39f,#a4f,#f33)'],
];
const WANN = [['', 'Immer'], ['kalt', 'Nur bei Kälte'], ['warm', 'Nur bei Wärme']];
const svgIcon = (body, cls) => '<svg class="' + (cls || 'ico') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
const ICON_CAMERA = svgIcon('<path d="M4 8.5A2.5 2.5 0 0 1 6.5 6H8l1.5-2h5L16 6h1.5A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.5"/>', 'ico big');
const ICON_LOCK = svgIcon('<rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>');
const ICON_NONE = svgIcon('<circle cx="12" cy="12" r="8"/><path d="m6.5 17.5 11-11"/>');
const ICON_PLUS = svgIcon('<path d="M12 5v14M5 12h14"/>');
const MAX_SIDE = 1000;      // längste Seite eines gespeicherten Fotos in Pixeln
const JPEG_QUALITY = 0.82;

const $ = (sel) => document.querySelector(sel);
const catById = (id) => CATS.find((c) => c.id === id);
const colorHex = (name) => (COLORS.find((c) => c[0] === name) || [])[1];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const ruhig = matchMedia('(prefers-reduced-motion: reduce)');

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function readLS(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v && typeof v === 'object' ? v : fallback; } catch (e) { return fallback; }
}
function writeLS(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* voll oder gesperrt */ } }

/* ---------- Tage (Ortszeit, als „2026-12-22“) ---------- */
function iso(d) { d = d || new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function dayPlus(n) { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return d; }
function daysSince(day) { return Math.round((new Date(iso() + 'T12:00') - new Date(day + 'T12:00')) / 864e5); }
function vorTagen(n) { return n <= 0 ? 'heute' : n === 1 ? 'gestern' : 'vor ' + n + ' Tagen'; }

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
  sort: localStorage.getItem('sort') || 'art',
  search: '',
  sel: null,                    // Schrank: Set mit ausgewählten Teilen, sonst null
  pick: readLS('pick', {}),     // Kategorie -> Teil-ID
  rowsOn: readLS('rowsOn', { jacke: false, pullover: true, tshirt: true, hose: true, schuhe: true }),
  lock: {},                     // Kategorie -> beim Vorschlag festhalten
  cat: 'tshirt',                // gewählte Kategorie unter der Bühne
  back: [],                     // frühere Outfits für „Zurück“
  editing: null, // Teil, das gerade bearbeitet wird
  draft: null,
  queue: [], queueTotal: 0,     // mehrere Fotos auf einmal
};
const urls = new Map(); // Teil-ID -> Objekt-URL für das Foto
function savePick() { writeLS('pick', state.pick); writeLS('rowsOn', state.rowsOn); }

function imgUrl(item) {
  if (!item) return '';
  let u = urls.get(item.id);
  if (!u || u.blob !== item.blob) {
    if (u) { const alt = u.url; setTimeout(() => URL.revokeObjectURL(alt), 15000); } // Bilder auf dem Schirm laden evtl. noch
    u = { url: URL.createObjectURL(item.blob), blob: item.blob };
    urls.set(item.id, u);
  }
  return u.url;
}
function forgetUrl(id) {
  const u = urls.get(id);
  if (u) { URL.revokeObjectURL(u.url); urls.delete(id); }
}


function itemById(id) { return state.items.find((i) => i.id === id); }
function itemsOf(cat) {
  return state.items.filter((i) => i.cat === cat).sort((a, b) => b.created - a.created);
}
// Teile, die gerade tragbar sind (nicht in der Wäsche) – außer es gibt sonst keine
function freeOf(cat) {
  const all = itemsOf(cat), clean = all.filter((i) => !i.wash);
  return clean.length ? clean : all;
}
function currentItem(cat) {
  if (state.rowsOn[cat] === false) return null;
  const it = itemById(state.pick[cat]);
  return it && it.cat === cat ? it : freeOf(cat)[0] || null;
}
function currentOutfit() {
  const pick = {};
  for (const c of CATS) { const it = currentItem(c.id); if (it) pick[c.id] = it.id; }
  return pick;
}
function itemLabel(item) {
  return item.name || [catById(item.cat).one, item.color].filter(Boolean).join(', ');
}
function lastWorn(item) { const w = item.worn || []; return w.length ? daysSince(w.reduce((a, b) => (a > b ? a : b))) : null; }

/* ---------- Hinweise ---------- */
let toastTimer = 0;
function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}

/* ---------- Ansichten wechseln ---------- */
const TITLES = { outfit: 'Outfit', closet: 'Schrank', saved: 'Outfits' };
function showView(view) {
  state.sel = null;
  state.view = view;
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('is-active', v.id === 'view-' + view));
  document.querySelectorAll('.tab[data-view]').forEach((t) => {
    t.classList.toggle('is-active', t.dataset.view === view);
    if (t.dataset.view === view) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
  });
  $('#title').textContent = TITLES[view];
  render();
}
function render() {
  $('#weatherBtn').hidden = state.view !== 'outfit' || !state.items.length;
  $('#selectBtn').hidden = state.view !== 'closet' || !state.items.length;
  $('#backupDot').hidden = !backupDue();
  renderWeather();
  if (state.view === 'outfit') renderOutfit();
  if (state.view === 'closet') renderCloset();
  if (state.view === 'saved') renderSaved();
}

/* ---------- Form eines Teils ausmessen ---------- */
const TOPS = ['tshirt', 'pullover', 'jacke']; // von innen nach außen
const shapes = new Map(), shapeJobs = new Map();
const shapeKey = (item) => item.id + ':' + (item.updated || 0) + ':' + (item.polish || 0);

// Seitenverhältnis und, bei freigestellten Teilen, Schultern, Rumpf, Saum und Ärmel (alles als Anteil 0..1)
function measure(img, item) {
  const r = img.naturalWidth / img.naturalHeight || 1, s = { r };
  if (!item.cutout) return s;
  const f = 150 / Math.max(img.naturalWidth, img.naturalHeight);
  const w = Math.max(8, Math.round(img.naturalWidth * f)), h = Math.max(8, Math.round(img.naturalHeight * f));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img._canvas || img, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data, on = (x, y) => d[(y * w + x) * 4 + 3] > 90;
  const span = (y) => { let a = -1, b = -1; for (let x = 0; x < w; x++) if (on(x, y)) { if (a < 0) a = x; b = x; } return a < 0 ? null : [a, b]; };
  if (item.cat === 'hose') {
    const top = []; // Bundweite: mittlere Breite im oberen Stück
    for (let y = Math.round(h * 0.05); y < h * 0.16; y++) { const q = span(y); if (q) top.push([q[1] - q[0] + 1, (q[0] + q[1]) / 2]); }
    if (top.length) { top.sort((a, b) => a[0] - b[0]); const q = top[top.length >> 1]; s.waist = Math.max(q[0] / w, 0.3); s.cx = q[1] / w; }
    // Säume: wo die beiden Hosenbeine unten enden
    const runs = [], y = Math.round(h * 0.93); let a = -1;
    for (let x = 0; x <= w; x++) { const o = x < w && on(x, y); if (o && a < 0) a = x; if (!o && a >= 0) { if (x - a > w * 0.1) runs.push([a / w, x / w]); a = -1; } }
    if (runs.length === 2) s.hems = runs;
    return s;
  }
  if (!TOPS.includes(item.cat)) return s;
  // Rumpf: zusammenhängendes Stück um die Mitte, dort wo die Ärmel nicht mitzählen
  const rows = [];
  for (let y = Math.round(h * 0.4); y < h; y++) {
    let m = -1;
    for (let k = 0; k < w * 0.1 && m < 0; k++) { if (on(Math.round(w / 2) + k, y)) m = Math.round(w / 2) + k; else if (on(Math.round(w / 2) - k, y)) m = Math.round(w / 2) - k; }
    if (m < 0) continue;
    let a = m, b = m; while (a > 0 && on(a - 1, y)) a--; while (b < w - 1 && on(b + 1, y)) b++;
    rows.push([b - a + 1, (a + b) / 2, y]);
  }
  if (rows.length < 5) return s;
  const last = rows[rows.length - 1][2], sorted = rows.filter((q) => q[2] < last - h * 0.04).map((q) => q[0]).sort((a, b) => a - b);
  const torso = Math.max(sorted[Math.floor(sorted.length * 0.15)] || 0, w * 0.3);
  const mids = rows.filter((q) => q[0] <= torso * 1.15).map((q) => q[1]).sort((a, b) => a - b), cx = mids[mids.length >> 1] || w / 2;
  let sh = 0;
  while (sh < h * 0.35) { const q = span(sh); if (q && q[1] - q[0] >= torso * 0.8) break; sh++; }
  Object.assign(s, { torso: torso / w, cx: cx / w, sh: sh / h, hem: (last + 1) / h, tips: {} });
  // Ärmel: die äußersten Punkte links und rechts vom Rumpf, von der Schulter aus gesehen
  for (const side of [-1, 1]) {
    const sx = cx + side * torso / 2, far = []; let max = 0;
    for (let y = sh; y < h; y++) for (let x = 0; x < w; x++) if (on(x, y) && (x - sx) * side > torso * 0.05) { const l = Math.hypot(x - sx, y - sh); far.push([l, x, y]); if (l > max) max = l; }
    if (far.length < w * h * 0.012) continue;
    const end = far.filter((q) => q[0] > max * 0.88);
    s.tips[side] = { x: end.reduce((t, q) => t + q[1], 0) / end.length / w, y: end.reduce((t, q) => t + q[2], 0) / end.length / h, long: max > torso * 1.02 };
  }
  return s;
}
function shapeOf(item) { // einmal je Teil messen
  const key = shapeKey(item);
  if (!shapeJobs.has(key)) shapeJobs.set(key, loadImage(item.blob).then((img) => { shapes.set(key, measure(img, item)); freeImage(img); }).catch((e) => { console.warn(e); shapes.set(key, {}); }));
  return shapeJobs.get(key);
}

/* ---------- Freigestellte Teile ausbessern ----------
   Das Ergebnis der KI bleibt in item.cut unverändert, angezeigt wird item.blob. */
const POLISH = 1; // Nummer erhöhen, wenn alle Teile neu ausgebessert werden sollen

function canvasOf(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
function spread(src, w, h, r, pick) { // kleinster oder größter Wert im Umkreis r
  const t = new Float32Array(w * h), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = src[y * w + x]; for (let k = -r; k <= r; k++) v = pick(v, x + k < 0 || x + k >= w ? v : src[y * w + x + k]); t[y * w + x] = v; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = t[y * w + x]; for (let k = -r; k <= r; k++) v = pick(v, y + k < 0 || y + k >= h ? v : t[(y + k) * w + x]); o[y * w + x] = v; }
  return o;
}

// Halb durchsichtige Flächen wieder deckend machen; weiche Kanten bleiben weich
function solidify(c) {
  const W = c.width, H = c.height, ctx = c.getContext('2d', { willReadFrequently: true }), im = ctx.getImageData(0, 0, W, H), d = im.data;
  const F = 3, w = Math.ceil(W / F), h = Math.ceil(H / F), small = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) small[y * w + x] = d[(Math.min(H - 1, y * F + 1) * W + Math.min(W - 1, x * F + 1)) * 4 + 3] / 255;
  const max = spread(small, w, h, 2, Math.max);
  const inner = spread(spread(small, w, h, 2, Math.min).map((v) => (v > 0.13 ? 1 : 0)), w, h, 1, Math.max);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4 + 3, k = ((y / F) | 0) * w + ((x / F) | 0), a = d[i] / 255;
    if (a > 0.05 && a < 0.99 && max[k] > 0.13) d[i] = 255 * (inner[k] ? 1 : Math.min(1, a / max[k]));
    else if (a <= 0.05) d[i] = 0;
  }
  ctx.putImageData(im, 0, 0);
}

// Schatten vom Fotografieren aufhellen: große dunkle Flecken an die helle Umgebung angleichen
function brighten(c) {
  const W = c.width, H = c.height, ctx = c.getContext('2d', { willReadFrequently: true });
  const w = 60, h = Math.max(8, Math.round(60 * H / W)), k = canvasOf(w, h), kx = k.getContext('2d', { willReadFrequently: true });
  kx.drawImage(c, 0, 0, w, h);
  const q = kx.getImageData(0, 0, w, h).data, light = new Float32Array(w * h), all = [], R = 5;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let sum = 0, n = 0;
    for (let v = -R; v <= R; v++) for (let u = -R; u <= R; u++) { const X = x + u, Y = y + v; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const i = (Y * w + X) * 4; if (q[i + 3] < 200) continue; sum += q[i] * 0.3 + q[i + 1] * 0.59 + q[i + 2] * 0.11; n++; }
    light[y * w + x] = n ? sum / n : 0; if (n && q[(y * w + x) * 4 + 3] > 200) all.push(sum / n);
  }
  if (!all.length) return;
  all.sort((a, b) => a - b);
  const goal = all[Math.floor(all.length * 0.8)], im = ctx.getImageData(0, 0, W, H), d = im.data;
  const at = (x, y) => light[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))] || goal;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4; if (!d[i + 3]) continue;
    const fx = x / W * w - 0.5, fy = y / H * h - 0.5, x0 = Math.floor(fx), y0 = Math.floor(fy), u = fx - x0, v = fy - y0;
    const l = (at(x0, y0) * (1 - u) + at(x0 + 1, y0) * u) * (1 - v) + (at(x0, y0 + 1) * (1 - u) + at(x0 + 1, y0 + 1) * u) * v;
    const g = Math.min(2.2, Math.max(1, Math.pow(goal / Math.max(l, 8), 0.85)));
    d[i] *= g; d[i + 1] *= g; d[i + 2] *= g; // Uint8Clamped begrenzt auf 255
  }
  ctx.putImageData(im, 0, 0);
}

// Berührt das Teil den linken oder rechten Bildrand, war es im Foto abgeschnitten
function croppedSides(c) {
  const ctx = c.getContext('2d', { willReadFrequently: true }), H = c.height;
  const run = (x) => { const d = ctx.getImageData(x, 0, 1, H).data; let best = 0, n = 0; for (let y = 0; y < H; y++) { n = d[y * 4 + 3] > 40 ? n + 1 : 0; if (n > best) best = n; } return best > H * 0.05; };
  return { left: run(0), right: run(c.width - 1) };
}
function flipped(c) { const o = canvasOf(c.width, c.height), x = o.getContext('2d'); x.translate(o.width, 0); x.scale(-1, 1); x.drawImage(c, 0, 0); return o; }

// Abgeschnittenen Ärmel durch den gespiegelten anderen ersetzen
function mirrorSleeve(c, cat) {
  const side = croppedSides(c);
  if (side.left === side.right) return c;
  if (side.left) { const o = mirrorSleeve(flipped(c), cat); return flipped(o); }
  const s = measure({ naturalWidth: c.width, naturalHeight: c.height, _canvas: c }, { cutout: true, cat });
  if (!s.torso || !s.tips[-1]) return c;
  const W = c.width, H = c.height, cx = s.cx * W, half = s.torso * W / 2, band = half * 0.22, edge = cx + half * 0.96;
  const top = (x) => { const d = c.getContext('2d', { willReadFrequently: true }).getImageData(clamp(Math.round(x), 0, W - 1), 0, 1, H).data; for (let y = 0; y < H; y++) if (d[y * 4 + 3] > 128) return y; return 0; };
  const dy = clamp(top(edge - band / 2) - top(2 * cx - edge + band / 2), -H * 0.07, H * 0.07);
  const out = canvasOf(Math.max(edge + 2, 2 * cx), H), layer = canvasOf(out.width, H), lx = layer.getContext('2d');
  lx.save(); lx.translate(2 * cx, dy); lx.scale(-1, 1); lx.drawImage(c, 0, 0); lx.restore();
  const g = lx.createLinearGradient(edge - band, 0, edge, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, '#000');
  lx.globalCompositeOperation = 'destination-in'; lx.fillStyle = g; lx.fillRect(0, 0, out.width, H);
  const ox = out.getContext('2d');
  ox.save(); ox.beginPath(); ox.rect(0, 0, edge, H); ox.clip(); ox.drawImage(c, 0, 0); ox.restore();
  ox.drawImage(layer, 0, 0);
  return out;
}

async function polishCut(blob, cat, hell) {
  const img = await loadImage(blob);
  let c = canvasOf(img.naturalWidth, img.naturalHeight);
  try { c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0); } finally { freeImage(img); }
  solidify(c);
  if (TOPS.includes(cat)) c = mirrorSleeve(c, cat);
  if (hell) brighten(c);
  return canvasBlob(c, 'image/png');
}
// Schon gespeicherte Teile nach einem Update einmal nachbessern
async function polishAll() {
  let n = 0;
  for (const old of state.items.slice()) {
    if (!old.cutout || !old.cut || old.polish === POLISH) continue;
    try {
      const blob = await polishCut(old.cut, old.cat, old.hell);
      const it = itemById(old.id);
      if (!it || it !== old) continue; // wurde inzwischen geändert oder gelöscht
      const neu = Object.assign({}, it, { blob, polish: POLISH });
      await DB.put('items', neu);
      Object.assign(it, neu); n++;
      if (Object.values(currentOutfit()).includes(it.id) && state.view === 'outfit') renderOutfit();
    } catch (e) { console.warn('Ausbessern', e); }
    await new Promise((r) => setTimeout(r, 20));
  }
  if (n && state.view !== 'outfit') render();
}

/* ---------- Puppe anziehen (für Bühne und Bild gleich) ----------
   Maße in einem Feld von 400 x 500: Mitte bei x = 200, Schultern bei y = 101, Bund bei 204, Knöchel bei 450. */
const FALLBACK = { muetze: 1.4, jacke: 1, pullover: 1, tshirt: 1, hose: 0.45, schuhe: 1.8, accessoire: 0.8 };
const WEITE = { tshirt: 112, pullover: 118, jacke: 126 }; // Rumpfbreite je Schicht
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
function fit(r, w, h) { return w / r > h ? { w: h * r, h } : { w, h: w / r }; }

function dress(items) {
  const boxes = [], doll = { legs: true, feet: [183, 217], footY: 0, arms: { '-1': null, 1: null } };
  let hems = null, saum = 0;
  const put = (cat, x, y, w, h, z) => boxes.push({ cat, x: x / 400, y: y / 400, w: w / 400, h: h / 400, z });
  const form = (c) => Object.assign({ r: FALLBACK[c] }, shapes.get(shapeKey(items[c])));
  if (items.hose) {
    const s = form('hose');
    if (s.waist) {
      let w = 95 / s.waist, h = w / s.r;
      if (1 / s.r > 1.22) { // lange Hose: bis zum Knöchel, Bund passend zur Hüfte
        w = clamp(250 * s.r, 92 / s.waist, 128 / s.waist); h = w / s.r; h = clamp(250, h * 0.75, h * 1.45); doll.legs = false;
      } else h = clamp(h, 90, 150);
      const x = 200 - s.cx * w;
      put('hose', x, 203, w, h, 1);
      if (!doll.legs) { // Füße gehören unter die Hosenbeine
        saum = 203 + h;
        hems = s.hems && s.hems.map((q) => [x + q[0] * w, x + q[1] * w]);
        doll.feet = hems ? hems.map((q) => (q[0] + q[1]) / 2) : null; doll.footY = 203 + h * 0.985 - 455;
      }
    } else { const q = fit(s.r, 190, 246); put('hose', 200 - q.w / 2, 206, q.w, q.h, 1); doll.legs = q.h < 200; }
  }
  if (items.schuhe) { const q = fit(form('schuhe').r, hems ? clamp(hems[1][1] - hems[0][0], 112, 160) : 128, 82); put('schuhe', 200 - q.w / 2, (saum ? Math.min(488, saum + 30) : 488) - q.h, q.w, q.h, 2); doll.feet = null; }
  TOPS.forEach((c, i) => {
    if (!items[c]) return;
    const s = form(c);
    doll.arms = { '-1': null, 1: null }; // die äußerste Schicht bestimmt die Arme
    if (!s.torso) { doll.arms = { '-1': 'weg', 1: 'weg' }; const q = fit(s.r, 184, 190); put(c, 200 - q.w / 2, 92, q.w, q.h, 3 + i); return; }
    const w = Math.min(WEITE[c] / s.torso, 350); let h = w / s.r;
    const len = (s.hem - s.sh) * h; h *= clamp(clamp(len, 138, 186) / len, 0.78, 1.28);
    const x = 200 - s.cx * w, y = 100 - s.sh * h;
    put(c, x, y, w, h, 3 + i);
    // Arme nur beim T-Shirt mit zwei klar erkannten kurzen Ärmeln. Lange Ärmel hängen frei, wie bei Puppen im Laden.
    const kurz = c === 'tshirt' && [-1, 1].every((k) => s.tips[k] && !s.tips[k].long);
    for (const k of [-1, 1]) doll.arms[k] = kurz ? { x: x + s.tips[k].x * w, y: y + s.tips[k].y * h } : 'weg';
  });
  // Unter einer weiteren Schicht sieht man vom Teil darunter keine Ärmel mehr
  const oben = TOPS.filter((c) => items[c]);
  for (const b of boxes) {
    const i = oben.indexOf(b.cat);
    if (i >= 0 && oben.slice(i + 1).some((c) => form(c).torso)) b.clip = [clamp((0.375 - b.x) / b.w, 0, 0.5), clamp((b.x + b.w - 0.625) / b.w, 0, 0.5)];
  }
  if (items.muetze) { const q = fit(form('muetze').r, 74, 62); put('muetze', 200 - q.w / 2, 52 - q.h, q.w, q.h, 7); }
  if (items.accessoire) { const q = fit(form('accessoire').r, 72, 92); put('accessoire', 330 - q.w / 2, 335 - q.h / 2, q.w, q.h, 8); }
  return { boxes, doll };
}

// Matte schwarze Schaufensterpuppe. Beine und Füße fallen weg, wenn Kleidung sie verdeckt.
function dollSvg(doll) {
  const arm = (side) => {
    const a = doll.arms[side], sx = 200 + side * 51, sy = 116;
    if (a === 'weg') return '';
    let pts, hand;
    if (!a) { pts = [[sx, sy], [200 + side * 70, 182], [200 + side * 78, 240]]; }
    else {
      const l = Math.hypot(a.x - sx, a.y - sy) || 1, dx = (a.x - sx) / l, dy = (a.y - sy) / l;
      const dir = (k) => { const vx = dx, vy = dy + k, m = Math.hypot(vx, vy); return [vx / m, vy / m]; };
      const u = dir(1.1), v = dir(3), q = [a.x + u[0] * 34, a.y + u[1] * 34];
      pts = [[sx, sy], [a.x - dx * 8, a.y - dy * 8], q, [q[0] + v[0] * 62, q[1] + v[1] * 62]];
    }
    const n = pts.length, end = pts[n - 1], pre = pts[n - 2], m = Math.hypot(end[0] - pre[0], end[1] - pre[1]) || 1;
    const hx = (end[0] - pre[0]) / m, hy = (end[1] - pre[1]) / m, deg = Math.atan2(hy, hx) * 180 / Math.PI - 90;
    hand = '<g transform="translate(' + (end[0] + hx * 11).toFixed(1) + ' ' + (end[1] + hy * 11).toFixed(1) + ') rotate(' + deg.toFixed(1) + ')"><path d="M-7 -9C-9 0 -8 10 -4 17C-2 20 3 20 5 16C8 9 8 0 7 -9Z" fill="url(#pk)"/></g>';
    const P = pts.map((q) => q.map((v) => v.toFixed(1)).join(' ')).join('L');
    return '<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M' + P + '" stroke="#1c201e" stroke-width="18"/><path d="M' + P + '" stroke="#2b302d" stroke-width="12"/><path d="M' + P + '" stroke="#3a413d" stroke-width="4" opacity=".8"/></g>' + hand;
  };
  const leg = '<path d="M159 206C156 222 151 238 152 260C154 304 164 330 166 354C163 384 173 420 176 450H194C197 414 200 384 197 354C199 322 200 296 200 266V206Z" fill="url(#pl)"/><path d="M176 268C180 300 184 326 183 350C184 384 187 414 186 444" fill="none" stroke="#454d48" stroke-width="5" stroke-linecap="round" opacity=".45"/>';
  const foot = '<path d="M176 446H194C194 456 198 466 197 475C196 484 171 484 169 475C168 466 176 458 176 446Z" fill="url(#pk)"/>';
  const both = (x) => x + '<g transform="matrix(-1 0 0 1 400 0)">' + x + '</g>';
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 500" width="800" height="1000"><defs>' +
    '<linearGradient id="pk"><stop offset="0" stop-color="#181b19"/><stop offset=".38" stop-color="#3e4541"/><stop offset=".62" stop-color="#2a2f2c"/><stop offset="1" stop-color="#131614"/></linearGradient>' +
    '<linearGradient id="pl"><stop offset="0" stop-color="#181b19"/><stop offset=".45" stop-color="#363c39"/><stop offset="1" stop-color="#151816"/></linearGradient></defs>' +
    '<ellipse cx="200" cy="482" rx="86" ry="10" fill="#0d1610" opacity=".34"/>' +
    (doll.legs ? both(leg) : '') + (doll.feet ? doll.feet.map((x, i) => '<g transform="matrix(' + (i ? -1 : 1) + ' 0 0 1 ' + (i ? x + 183 : x - 183).toFixed(1) + ' ' + doll.footY.toFixed(1) + ')">' + foot + '</g>').join('') : '') + arm(-1) + arm(1) +
    '<path d="M188 70V90C187 99 166 101 151 106C141 110 139 124 143 140C146 160 156 180 158 202C158 214 155 226 154 240Q178 252 200 276Q222 252 246 240C245 226 242 214 242 202C244 180 254 160 257 140C261 124 259 110 249 106C234 101 213 99 212 90V70Z" fill="url(#pk)"/>' +
    '<path d="M188 78C194 88 206 88 212 78V88C206 95 194 95 188 88Z" fill="#0e110f" opacity=".6"/>' +
    '<path d="M200 12C185 12 175 25 175 45C175 64 188 84 200 84C212 84 225 64 225 45C225 25 215 12 200 12Z" fill="url(#pk)"/>' +
    '<path d="M187 26C183 32 181 40 182 50" fill="none" stroke="#6a746e" stroke-width="4" stroke-linecap="round" opacity=".5"/></svg>';
}

/* ---------- Outfit-Ansicht: Bühne ---------- */
const FIG_H = 1.25; // Feld der Figur ist 4:5
let dollNow = '', peekTimer = 0;
// Wer eine verdeckte Schicht wählt, sieht kurz durch die Schichten darüber
function peek(cat) {
  state.peek = TOPS.includes(cat) ? cat : null;
  clearTimeout(peekTimer);
  if (state.peek) peekTimer = setTimeout(() => { state.peek = null; if (state.view === 'outfit' && state.items.length) renderStage(); }, 3500);
}
const pieces = new Map(); // Kategorie -> Element auf der Bühne

function renderOutfit() {
  const empty = !state.items.length;
  $('#outfitEmpty').hidden = !empty;
  $('#outfitWork').hidden = empty;
  if (empty) return;
  if (!itemsOf(state.cat).length) state.cat = (CATS.find((c) => currentItem(c.id)) || CATS.find((c) => itemsOf(c.id).length)).id;
  renderStage();
  renderTray();
  if (!state.cutTip && ['hose', ...TOPS].some((c) => { const it = currentItem(c); return it && !it.cutout; })) {
    state.cutTip = true; note('Tipp: Ohne Hintergrund passt es der Puppe richtig');
  }
}

function renderStage() {
  const fig = $('#figure'), items = {};
  for (const c of CATS) { const it = currentItem(c.id); if (it) items[c.id] = it; }
  const { boxes, doll } = dress(items), svg = dollSvg(doll);
  if (svg !== dollNow) { $('#doll').innerHTML = svg; dollNow = svg; }
  for (const [cat, p] of pieces) if (!items[cat]) { p.remove(); pieces.delete(cat); }
  for (const b of boxes) {
    const item = items[b.cat];
    let p = pieces.get(b.cat);
    if (!p) {
      p = el('button', 'piece'); p.type = 'button'; p.dataset.cat = b.cat;
      p.appendChild(el('img')); p.firstChild.alt = ''; p.firstChild.draggable = false;
      addSwipe(p, b.cat);
      pieces.set(b.cat, p); fig.appendChild(p);
    }
    p.style.cssText = 'left:' + b.x * 100 + '%;top:' + (b.y / FIG_H) * 100 + '%;width:' + b.w * 100 + '%;height:' + (b.h / FIG_H) * 100 + '%;z-index:' + b.z;
    p.classList.toggle('is-photo', !item.cutout);
    p.firstChild.style.clipPath = b.clip && state.peek !== b.cat ? 'inset(-10% ' + b.clip[1] * 100 + '% -10% ' + b.clip[0] * 100 + '%)' : '';
    p.classList.toggle('is-through', !!state.peek && !!items[state.peek] && TOPS.indexOf(b.cat) > TOPS.indexOf(state.peek));
    p.setAttribute('aria-label', catById(b.cat).one + ': ' + itemLabel(item) + '. Wischen oder Pfeiltasten zum Wechseln');
    const img = p.firstChild, src = imgUrl(item);
    if (img.getAttribute('src') !== src) img.src = src;
    if (!shapes.has(shapeKey(item))) shapeOf(item).then(() => { if (state.view === 'outfit' && currentItem(b.cat) === item) renderStage(); });
  }
  // ✕ oben rechts am gewählten Teil
  const b = boxes.find((x) => x.cat === state.cat), off = $('#takeOff');
  off.hidden = !b;
  if (b) {
    off.style.left = Math.min(b.x + b.w, 1) * 100 + '%'; off.style.top = Math.max((b.y + (b.cat === 'hose' ? b.h * 0.45 : 0)) / FIG_H, 0.03) * 100 + '%';
    off.setAttribute('aria-label', catById(b.cat).one + ' aus dem Outfit nehmen');
  }
  $('#stageEmpty').hidden = boxes.length > 0;
  $('#undoBtn').hidden = !state.back.length;
  const ids = Object.values(items), today = iso();
  $('#wearBtn').classList.toggle('is-on', ids.length > 0 && ids.every((i) => (i.worn || []).includes(today)));
  $('#wearText').textContent = $('#wearBtn').classList.contains('is-on') ? 'Heute an' : 'Anziehen';
}

let noteTimer = 0;
function note(text) {
  const n = $('#note'); n.textContent = text || ''; n.hidden = !text;
  clearTimeout(noteTimer); noteTimer = setTimeout(() => { n.hidden = true; }, 6000);
}

// Ein Teil weiter (+1) oder zurück (-1), mit Schieben zur Seite
async function step(cat, dir, fromX) {
  const list = freeOf(cat), now = currentItem(cat), p = pieces.get(cat);
  if (!now) return;
  if (list.length < 2 && list[0] === now) {
    if (p) p.style.transform = '';
    renderStage();
    note('Du hast erst ' + (itemsOf(cat).length > 1 ? 'ein sauberes Teil' : 'ein Teil') + ' in „' + catById(cat).name + '“.');
    return;
  }
  const i = list.indexOf(now);
  const next = list[((i < 0 ? 0 : i + dir) + list.length) % list.length];
  localStorage.setItem('kannWischen', '1'); note('');
  state.cat = cat; state.pick[cat] = next.id; savePick(); if (state.peek) peek(cat);
  const pre = new Image(); pre.src = imgUrl(next);
  const ready = pre.decode().catch(() => {});
  if (p && !ruhig.matches) {
    p.style.transform = '';
    await p.animate([{ transform: 'translateX(' + (fromX || 0) + 'px)', opacity: 1 }, { transform: 'translateX(' + -dir * 130 + 'px)', opacity: 0 }], { duration: 120, easing: 'ease-in' }).finished.catch(() => {});
  } else if (p) p.style.transform = '';
  await ready;
  if (state.view !== 'outfit') return;
  renderStage(); renderTray();
  const q = pieces.get(cat);
  if (q && !ruhig.matches) q.animate([{ transform: 'translateX(' + dir * 110 + 'px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: 'cubic-bezier(.2,.9,.3,1)' });
}

function addSwipe(p, cat) {
  let x0 = 0, dx = 0, t0 = 0, on = false;
  p.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    on = true; x0 = e.clientX; dx = 0; t0 = e.timeStamp;
    p.setPointerCapture(e.pointerId);
  });
  p.addEventListener('pointermove', (e) => {
    if (!on) return;
    dx = e.clientX - x0;
    if (Math.abs(dx) > 6) $('#takeOff').hidden = true;
    if (Math.abs(dx) > 6) p.style.transform = 'translateX(' + dx + 'px) rotate(' + dx / 40 + 'deg)';
  });
  const end = (e) => {
    if (!on) return;
    on = false;
    const quick = Math.abs(dx) > 18 && Math.abs(dx) / Math.max(1, e.timeStamp - t0) > 0.35;
    if (e.type === 'pointerup' && (Math.abs(dx) > 48 || quick)) { step(cat, dx < 0 ? 1 : -1, dx); return; }
    p.style.transform = ''; renderStage();
    if (e.type === 'pointerup' && Math.abs(dx) <= 8) selectCat(cat);
  };
  p.addEventListener('pointerup', end);
  p.addEventListener('pointercancel', end);
  p.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); step(cat, e.key === 'ArrowRight' ? 1 : -1); }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectCat(cat); }
  });
}

function takeOff(cat) { // nur aus dem Outfit, das Teil bleibt im Schrank
  rememberOutfit();
  state.rowsOn[cat] = false; state.lock[cat] = false; savePick(); renderOutfit();
}
$('#takeOff').addEventListener('click', () => takeOff(state.cat));

function selectCat(cat) { state.cat = cat; renderStage(); renderTray(); }

/* ---------- Auswahl unter der Bühne ---------- */
function renderTray() {
  const cats = $('#trayCats');
  const keep = cats.scrollLeft;
  cats.textContent = '';
  for (const c of CATS) {
    const on = !!currentItem(c.id);
    const b = el('button', 'chip' + (state.cat === c.id ? ' is-on' : '') + (on ? '' : ' is-out'), c.name);
    b.type = 'button'; b.setAttribute('aria-pressed', state.cat === c.id);
    if (state.lock[c.id] && on) b.insertAdjacentHTML('beforeend', ICON_LOCK);
    b.addEventListener('click', () => { peek(c.id); selectCat(c.id); });
    cats.appendChild(b);
  }
  cats.scrollLeft = keep;
  const chip = cats.querySelector('.is-on');
  if (chip) scrollIntoRow(cats, chip);

  const cat = state.cat, box = $('#trayItems'), now = currentItem(cat);
  const sameCat = box.dataset.cat === cat, keepX = box.scrollLeft, keepY = box.scrollTop;
  box.textContent = ''; box.dataset.cat = cat;
  const tool = (icon, text, on, fn) => {
    const b = el('button', 'pick tool' + (on ? ' is-on' : '')); b.type = 'button';
    b.innerHTML = icon; b.appendChild(el('span', '', text)); b.setAttribute('aria-pressed', !!on);
    b.addEventListener('click', fn); box.appendChild(b);
  };
  const list = itemsOf(cat);
  if (list.length) {
    tool(ICON_NONE, 'Ohne', !now, () => { if (now) takeOff(cat); });
    tool(ICON_LOCK, 'Festhalten', !!(now && state.lock[cat]), () => {
      if (!now) { toast('Wähl zuerst ein Teil aus.'); return; }
      state.lock[cat] = !state.lock[cat];
      if (state.lock[cat]) toast(catById(cat).one + ' bleibt beim Vorschlag so.');
      renderTray();
    });
  }
  for (const item of list) {
    const b = el('button', 'pick' + (now === item ? ' is-on' : '') + (item.cutout ? ' is-cut' : '') + (item.wash ? ' is-wash' : ''));
    b.type = 'button'; b.setAttribute('aria-pressed', now === item);
    b.setAttribute('aria-label', itemLabel(item) + (item.wash ? ', in der Wäsche' : ''));
    const img = el('img'); img.src = imgUrl(item); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
    b.appendChild(img);
    if (item.wash) b.appendChild(el('small', '', 'Wäsche'));
    b.addEventListener('click', () => { state.rowsOn[cat] = true; state.pick[cat] = item.id; savePick(); note(''); peek(cat); renderOutfit(); });
    box.appendChild(b);
  }
  tool(ICON_PLUS, list.length ? 'Neu' : catById(cat).one + ' hinzufügen', false, () => openItemSheet(null, cat));
  if (sameCat) { box.scrollLeft = keepX; box.scrollTop = keepY; } else { box.scrollLeft = 0; box.scrollTop = 0; }
  const sel = box.querySelector('.pick.is-on:not(.tool)');
  if (sel) scrollIntoRow(box, sel);
}
function scrollIntoRow(box, node) {
  const a = node.offsetLeft - box.offsetLeft, b = a + node.offsetWidth;
  if (a < box.scrollLeft + 8 || b > box.scrollLeft + box.clientWidth - 8) box.scrollLeft = a - (box.clientWidth - node.offsetWidth) / 2;
}

/* ---------- Farben erkennen und beurteilen ---------- */
function lab(r, g, b) {
  const f = (v) => { v /= 255; return v > 0.04045 ? Math.pow((v + 0.055) / 1.055, 2.4) : v / 12.92; };
  const R = f(r), G = f(g), B = f(b), k = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = k((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.9505), y = k(0.2126 * R + 0.7152 * G + 0.0722 * B), z = k((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.089);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const PALETTE = COLORS.filter((c) => c[1][0] === '#').map(([name, h]) => [name, lab(parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16))]);
const NEUTRAL = ['Schwarz', 'Weiß', 'Grau', 'Navy', 'Beige', 'Braun'];

// Häufigste Farbe eines Teils. Bei Fotos mit Hintergrund zählt nur die Mitte.
async function dominantColor(blob, isCut) {
  const img = await loadImage(blob);
  try {
    const N = 48, c = document.createElement('canvas'); c.width = c.height = N;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    const w = img.naturalWidth, h = img.naturalHeight, m = isCut ? 0 : 0.3;
    ctx.drawImage(img, w * m, h * m, w * (1 - 2 * m), h * (1 - 2 * m), 0, 0, N, N);
    const d = ctx.getImageData(0, 0, N, N).data, votes = {};
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 200) continue;
      const [L, a, b] = lab(d[i], d[i + 1], d[i + 2]);
      let best = '', bd = Infinity;
      // Helligkeit zählt weniger als der Farbton, wegen Falten und Schatten
      for (const [name, q] of PALETTE) { const dd = (L - q[0]) ** 2 * 0.45 + (a - q[1]) ** 2 + (b - q[2]) ** 2; if (dd < bd) { bd = dd; best = name; } }
      votes[best] = (votes[best] || 0) + 1; n++;
    }
    const top = Object.entries(votes).sort((x, y) => y[1] - x[1]);
    if (!n) return '';
    const bunt = top.filter(([name, v]) => !NEUTRAL.includes(name) && v / n > 0.12).length;
    return bunt >= 3 && top[0][1] / n < 0.45 ? 'Bunt' : top[0][0];
  } finally { freeImage(img); }
}

// Teile ohne eingetragene Farbe: im Hintergrund erkennen, nur für die Vorschläge
const autoColor = readLS('autoColor', {});
const colorOf = (item) => item.color || autoColor[item.id + ':' + (item.updated || 0)] || '';
async function learnColors() {
  let changed = false;
  for (const it of state.items.slice()) {
    const key = it.id + ':' + (it.updated || 0);
    if (it.color || autoColor[key] !== undefined) continue;
    try { autoColor[key] = await dominantColor(it.blob, it.cutout); changed = true; } catch (e) { autoColor[key] = ''; }
    await new Promise((r) => setTimeout(r, 30));
  }
  if (changed) writeLS('autoColor', autoColor);
}

const HUE = { Rot: 5, Orange: 28, Gelb: 48, Oliv: 75, Grün: 135, Hellblau: 205, Blau: 220, Lila: 268, Rosa: 340 };
// 0 (beißt sich) bis 1 (passt): eine kräftige Farbe zu ruhigen Farben ist ideal
function harmony(items) {
  const kraft = new Set();
  for (const it of items) {
    const c = colorOf(it);
    if (!c || NEUTRAL.includes(c)) continue;
    if (it.cat === 'hose' && (c === 'Blau' || c === 'Hellblau')) continue; // Jeans passen zu allem
    kraft.add(c);
  }
  const k = [...kraft];
  if (!k.length) return 0.8;
  if (k.length === 1) return 1;
  if (k.length > 2 || k.includes('Bunt')) return 0;
  let d = Math.abs(HUE[k[0]] - HUE[k[1]]); d = Math.min(d, 360 - d);
  return d <= 65 ? 0.7 : d >= 150 ? 0.45 : 0.2;
}

/* ---------- Vorschlag ---------- */
function rememberOutfit() {
  state.back.push({ pick: currentOutfit(), on: Object.assign({}, state.rowsOn) });
  if (state.back.length > 15) state.back.shift();
}
function suggest() {
  const w = weatherNow(), on = {};
  for (const c of CATS) on[c.id] = state.rowsOn[c.id] !== false;
  if (w) { // Schichten nach Temperatur
    const has = (c) => freeOf(c).length > 0;
    if (!state.lock.jacke) on.jacke = has('jacke') && (w.t < 11 || w.rain);
    if (!state.lock.pullover) on.pullover = has('pullover') && w.t < 17;
    if (!state.lock.muetze && w.t >= 5) on.muetze = false;
    if (!state.lock.tshirt) on.tshirt = has('tshirt');
  }
  const pool = {};
  for (const c of CATS) {
    if (!on[c.id]) continue;
    if (state.lock[c.id] && currentItem(c.id)) { pool[c.id] = [currentItem(c.id)]; continue; }
    let list = freeOf(c.id);
    if (w) {
      const passt = list.filter((i) => !(i.wann === 'warm' && w.t < 15) && !(i.wann === 'kalt' && w.t > 18));
      if (passt.length) list = passt;
    }
    if (list.length) pool[c.id] = list;
  }
  const cats = Object.keys(pool), before = JSON.stringify(currentOutfit());
  let best = null, bestScore = -Infinity;
  for (let n = 0; n < 160; n++) {
    const pick = {}, chosen = [];
    for (const c of CATS) if (pool[c.id]) { const it = pool[c.id][Math.floor(Math.random() * pool[c.id].length)]; pick[c.id] = it.id; chosen.push(it); }
    if (JSON.stringify(pick) === before) continue;
    const fresh = chosen.reduce((s, i) => { const d = lastWorn(i); return s + (d === null ? 1 : Math.min(d, 14) / 14); }, 0) / chosen.length;
    const score = harmony(chosen) + fresh * 0.6 + Math.random() * 0.45;
    if (score > bestScore) { bestScore = score; best = pick; }
  }
  if (!best || !cats.length) { toast('Für einen Vorschlag brauchst du mehr Teile, die sauber und nicht festgehalten sind.'); return; }
  rememberOutfit(); state.peek = null;
  for (const c of CATS) if (itemsOf(c.id).length) state.rowsOn[c.id] = !!best[c.id];
  Object.assign(state.pick, best); savePick();
  renderOutfit();
  if (!ruhig.matches) [...pieces.values()].forEach((p, i) => p.animate([{ transform: 'translateY(14px) scale(.96)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, delay: i * 35, fill: 'backwards', easing: 'cubic-bezier(.2,.9,.3,1)' }));
  const farben = [...new Set(Object.values(best).map((id) => colorOf(itemById(id))).filter(Boolean))];
  const text = farben.length > 1 ? farben.slice(0, -1).join(', ') + ' und ' + farben[farben.length - 1] : farben[0] ? 'Alles in ' + farben[0] : '';
  note([text, w && w.short].filter(Boolean).join(', '));
}
$('#suggestBtn').addEventListener('click', suggest);
$('#undoBtn').addEventListener('click', () => {
  const b = state.back.pop();
  if (!b) return;
  state.rowsOn = b.on; Object.assign(state.pick, b.pick); savePick(); note(''); renderOutfit();
});

/* ---------- Anziehen: merkt sich, was wann getragen wurde ---------- */
$('#wearBtn').addEventListener('click', async () => {
  const list = Object.values(currentOutfit()).map(itemById), today = iso();
  if (!list.length) { toast('Wähl zuerst etwas zum Anziehen aus.'); return; }
  const undo = list.every((i) => (i.worn || []).includes(today));
  try {
    for (const it of list) {
      const worn = (it.worn || []).filter((d) => d !== today);
      if (!undo) worn.push(today);
      it.worn = worn.slice(-400);
      await DB.put('items', it);
    }
  } catch (err) { console.error(err); toast('Konnte nicht gespeichert werden. Ist der Speicher voll?'); return; }
  renderStage();
  toast(undo ? 'Für heute wieder ausgetragen' : 'Eingetragen: heute angezogen');
});

/* ---------- Wetter ---------- */
const WETTER_FEST = { kalt: ['Kalt', 3], mild: ['Mild', 13], warm: ['Warm', 23] };
let wetter = readLS('wetter', { art: '' }); // art: '', 'auto', 'kalt', 'mild', 'warm'

function weatherNow() {
  if (WETTER_FEST[wetter.art]) { const [n, t] = WETTER_FEST[wetter.art]; return { t, rain: false, chip: n, short: 'für ' + n.toLowerCase() + 'es Wetter' }; }
  if (wetter.art === 'auto' && wetter.when && Date.now() - wetter.when < 6 * 36e5) {
    const g = Math.round(wetter.now);
    return { t: (wetter.now + wetter.max) / 2, rain: wetter.rain, chip: g + '°' + (wetter.rain ? ', Regen' : ''), short: 'für ' + g + '°' + (wetter.rain ? ' und Regen' : '') };
  }
  return null;
}
function renderWeather() {
  const w = weatherNow();
  $('#weatherText').textContent = w ? w.chip : 'Wetter';
  $('#weatherBtn').classList.toggle('is-on', !!w);
  document.querySelectorAll('#weatherSheet [data-wetter]').forEach((b) => { b.classList.toggle('is-on', b.dataset.wetter === wetter.art); b.setAttribute('aria-pressed', b.dataset.wetter === wetter.art); });
}
async function fetchWeather() {
  const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + wetter.lat + '&longitude=' + wetter.lon +
    '&current=temperature_2m&daily=temperature_2m_max,precipitation_probability_max&timezone=auto&forecast_days=1';
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 9000);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error('Wetter ' + r.status);
    const d = await r.json(), now = d.current.temperature_2m, max = d.daily.temperature_2m_max[0];
    if (typeof now !== 'number' || typeof max !== 'number') throw new Error('Wetterdaten unvollständig');
    Object.assign(wetter, { now, max, rain: (d.daily.precipitation_probability_max[0] || 0) >= 55, when: Date.now() });
    writeLS('wetter', wetter);
  } finally { clearTimeout(t); }
}
async function setWeather(art) {
  const status = $('#weatherStatus');
  if (art !== 'auto') { wetter = { art, lat: wetter.lat, lon: wetter.lon }; writeLS('wetter', wetter); renderWeather(); closeSheet($('#weatherSheet')); return; }
  status.textContent = 'Standort und Wetter werden abgefragt …';
  try {
    const pos = await new Promise((res, rej) => (navigator.geolocation ? navigator.geolocation.getCurrentPosition(res, rej, { timeout: 12000, maximumAge: 36e5 }) : rej(new Error('kein Standort'))));
    // auf etwa 10 km gerundet: reicht fürs Wetter und verrät nicht die Adresse
    wetter = { art: 'auto', lat: pos.coords.latitude.toFixed(1), lon: pos.coords.longitude.toFixed(1) };
    await fetchWeather();
    status.textContent = '';
    renderWeather(); closeSheet($('#weatherSheet'));
  } catch (err) {
    console.warn(err);
    wetter = { art: '' }; writeLS('wetter', wetter); renderWeather();
    status.textContent = err && err.code === 1 ? 'Der Standort ist nicht erlaubt. Wähl das Wetter unten selbst aus.' : 'Das Wetter ist gerade nicht erreichbar. Wähl es unten selbst aus.';
  }
}
$('#weatherBtn').addEventListener('click', () => { $('#weatherStatus').textContent = ''; renderWeather(); openSheet('#weatherSheet'); });
document.querySelectorAll('#weatherSheet [data-wetter]').forEach((b) => b.addEventListener('click', () => setWeather(b.dataset.wetter)));

/* ---------- Schrank ---------- */
function renderCloset() {
  const filter = $('#closetFilter'), keep = filter.scrollLeft;
  filter.textContent = '';
  const wash = state.items.filter((i) => i.wash);
  if (state.filter === 'wash' && !wash.length) state.filter = 'alle';
  const mkChip = (id, label, n) => {
    const c = el('button', 'chip' + (state.filter === id ? ' is-on' : ''), label);
    c.appendChild(el('span', 'num', n)); c.setAttribute('aria-pressed', state.filter === id);
    c.addEventListener('click', () => { state.filter = id; renderCloset(); });
    filter.appendChild(c);
  };
  mkChip('alle', 'Alle', state.items.length);
  if (wash.length) mkChip('wash', 'Wäsche', wash.length);
  for (const id of CAT_PICK_ORDER) { const n = itemsOf(id).length; if (n || state.filter === id) mkChip(id, catById(id).name, n); }
  filter.scrollLeft = keep;
  $('#closetTools').hidden = !state.items.length;
  $('#closetSort').value = state.sort;
  $('#washDone').hidden = state.filter !== 'wash' || !!state.sel;
  renderSelBar();

  const q = state.search.trim().toLowerCase();
  const old = (i) => { const d = lastWorn(i); return d === null ? 1e6 : d; };
  const cmp = {
    art: (a, b) => CAT_PICK_ORDER.indexOf(a.cat) - CAT_PICK_ORDER.indexOf(b.cat) || b.created - a.created,
    neu: (a, b) => b.created - a.created,
    lange: (a, b) => old(b) - old(a) || a.created - b.created,
    oft: (a, b) => (b.worn || []).length - (a.worn || []).length || b.created - a.created,
  };
  const list = state.items
    .filter((i) => state.filter === 'alle' || (state.filter === 'wash' ? i.wash : i.cat === state.filter))
    .filter((i) => !q || [i.name, catById(i.cat).name, colorOf(i)].join(' ').toLowerCase().includes(q))
    .sort(cmp[state.sort] || cmp.art);
  const grid = $('#closetGrid');
  grid.textContent = '';
  $('#closetEmpty').hidden = list.length > 0;
  $('#closetEmptyText').textContent = q ? 'Nichts gefunden für „' + state.search.trim() + '“.' : 'Hier ist noch nichts.';
  for (const item of list) {
    const t = el('button', 'tile' + (item.cutout ? ' is-cut' : '') + (item.wash ? ' is-wash' : ''));
    const pic = el('span', 'tile-pic');
    const img = el('img'); img.src = imgUrl(item); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
    pic.appendChild(img);
    if (item.wash) pic.appendChild(el('small', '', 'In der Wäsche'));
    t.appendChild(pic);
    const info = el('span', 'tile-info'), n = el('span', 'tile-name');
    const farbe = colorOf(item);
    if (farbe) { const d = el('i', 'dot'); d.style.background = colorHex(farbe) || '#888'; n.appendChild(d); }
    n.appendChild(el('b', '', item.name || catById(item.cat).one)); info.appendChild(n);
    const d = lastWorn(item);
    info.appendChild(el('small', '', d === null ? 'Noch nicht getragen' : 'Getragen: ' + vorTagen(d)));
    t.appendChild(info);
    if (state.sel) mark(t, item);
    t.addEventListener('click', () => {
      if (!state.sel) { openItemSheet(item); return; }
      if (!state.sel.delete(item.id)) state.sel.add(item.id);
      mark(t, item); renderSelBar();
    });
    grid.appendChild(t);
  }
}
// Mehrere Teile auswählen, um sie zu löschen oder in die Wäsche zu geben
function mark(tile, item) { const on = state.sel.has(item.id); tile.classList.toggle('is-sel', on); tile.setAttribute('aria-pressed', on); }
function renderSelBar() {
  const n = state.sel ? state.sel.size : 0;
  $('#view-closet').classList.toggle('is-selecting', !!state.sel);
  $('#selectBtn').textContent = state.sel ? 'Fertig' : 'Auswählen';
  $('#selBar').hidden = !state.sel;
  $('#selDelete').textContent = n ? n + ' löschen' : 'Löschen';
  $('#selDelete').disabled = $('#selWash').disabled = !n;
}
$('#selectBtn').addEventListener('click', () => {
  state.sel = state.sel ? null : new Set(); renderCloset();
  if (state.sel) toast('Tippe die Teile an, die du auswählen willst.');
});
$('#selDelete').addEventListener('click', () => {
  const ids = [...state.sel], n = ids.length;
  confirmAction(n === 1 ? '1 Teil wirklich löschen?' : n + ' Teile wirklich löschen?', async () => {
    for (const id of ids) { await DB.del('items', id); forgetUrl(id); }
    state.items = state.items.filter((i) => !ids.includes(i.id));
    state.sel = null; render();
    toast(n === 1 ? '1 Teil gelöscht' : n + ' Teile gelöscht');
  });
});
$('#selWash').addEventListener('click', async () => {
  const list = state.items.filter((i) => state.sel.has(i.id));
  for (const it of list) { it.wash = true; await DB.put('items', it); }
  state.sel = null; render();
  toast(list.length === 1 ? '1 Teil ist in der Wäsche' : list.length + ' Teile sind in der Wäsche');
});
$('#closetSearch').addEventListener('input', (e) => { state.search = e.target.value; renderCloset(); });
$('#closetSort').addEventListener('change', (e) => { state.sort = e.target.value; localStorage.setItem('sort', state.sort); renderCloset(); });
$('#washDone').addEventListener('click', async () => {
  const list = state.items.filter((i) => i.wash);
  for (const it of list) { it.wash = false; await DB.put('items', it); }
  state.filter = 'alle'; renderCloset();
  toast(list.length === 1 ? '1 Teil ist wieder sauber' : list.length + ' Teile sind wieder sauber');
});

/* ---------- Gespeicherte Outfits und Woche ---------- */
function outfitOn(day) { return state.outfits.find((o) => (o.plan || []).includes(day)); }
async function planOutfit(o, day) { // pro Tag höchstens ein Outfit; vergangene Tage fallen weg
  const today = iso();
  for (const x of state.outfits) {
    const before = x.plan || [], plan = before.filter((d) => d !== day && d >= today);
    if (x === o) plan.push(day);
    if (plan.length !== before.length || x === o) { x.plan = plan; await DB.put('outfits', x); }
  }
}
const lookImg = (o) => { const i = el('img'); i.alt = ''; savedLook(o).then((u) => { if (u) i.src = u; }); return i; };
function dayName(n) { return n === 0 ? 'Heute' : n === 1 ? 'Morgen' : dayPlus(n).toLocaleDateString('de-DE', { weekday: 'long' }); }

function renderSaved() {
  const list = state.outfits.slice().sort((a, b) => b.created - a.created);
  $('#savedEmpty').hidden = list.length > 0;
  $('#weekBox').hidden = !list.length;
  const week = $('#week'); week.textContent = '';
  for (let n = 0; n < 7; n++) {
    const day = iso(dayPlus(n)), o = outfitOn(day);
    const b = el('button', 'day' + (o ? ' has' : '')); b.type = 'button';
    b.setAttribute('aria-label', dayName(n) + ': ' + (o ? o.name : 'noch nichts geplant'));
    const pic = el('span', 'day-pic');
    if (o) pic.appendChild(lookImg(o)); else pic.innerHTML = ICON_PLUS;
    b.appendChild(pic);
    b.appendChild(el('span', 'day-name', n < 2 ? dayName(n) : dayPlus(n).toLocaleDateString('de-DE', { weekday: 'short' }).replace('.', '')));
    b.addEventListener('click', () => openDay(n));
    week.appendChild(b);
  }
  const box = $('#savedList'); box.textContent = '';
  for (const o of list) {
    const card = el('button', 'saved-card'); card.type = 'button';
    card.appendChild(lookImg(o));
    const meta = el('span', 'saved-meta');
    meta.appendChild(el('b', '', o.name));
    const n = CATS.filter((c) => itemById(o.items[c.id])).length;
    meta.appendChild(el('small', '', n + (n === 1 ? ' Teil' : ' Teile')));
    card.appendChild(meta);
    card.addEventListener('click', () => openOutfit(o));
    box.appendChild(card);
  }
}

let dayIndex = 0;
function openDay(n) {
  dayIndex = n;
  const now = outfitOn(iso(dayPlus(n))), box = $('#dayList');
  $('#dayTitle').textContent = dayName(n);
  box.textContent = '';
  for (const o of state.outfits.slice().sort((a, b) => b.created - a.created)) {
    const b = el('button', 'saved-card' + (o === now ? ' is-on' : '')); b.type = 'button';
    b.appendChild(lookImg(o)); const m = el('span', 'saved-meta'); m.appendChild(el('b', '', o.name)); b.appendChild(m);
    b.addEventListener('click', async () => { await planOutfit(o, iso(dayPlus(dayIndex))); closeSheet($('#daySheet')); renderSaved(); toast(o.name + ' ist für ' + dayName(dayIndex) + ' geplant'); });
    box.appendChild(b);
  }
  $('#dayClear').hidden = !now;
  openSheet('#daySheet');
}
$('#dayClear').addEventListener('click', async () => { await planOutfit(null, iso(dayPlus(dayIndex))); closeSheet($('#daySheet')); renderSaved(); });

let openO = null;
async function openOutfit(o) {
  openO = o;
  $('#oName').value = o.name;
  const img = $('#oImg'); img.removeAttribute('src');
  openSheet('#oSheet');
  const u = await savedLook(o); if (u && openO === o) img.src = u;
}
async function saveOName() {
  const name = $('#oName').value.trim();
  if (openO && name && name !== openO.name) { openO.name = name; await DB.put('outfits', openO); if (state.view === 'saved') renderSaved(); }
}
$('#oName').addEventListener('change', saveOName);
$('#oForm').addEventListener('submit', (e) => { e.preventDefault(); $('#oName').blur(); });
$('#oWear').addEventListener('click', () => { closeSheet($('#oSheet')); loadOutfit(openO); });
$('#oShare').addEventListener('click', () => { closeSheet($('#oSheet')); showLook(openO.items, openO.name); });
$('#oDelete').addEventListener('click', () => {
  const o = openO;
  confirmAction('„' + o.name + '“ löschen?', async () => {
    await DB.del('outfits', o.id);
    state.outfits = state.outfits.filter((x) => x.id !== o.id);
    closeSheet($('#oSheet')); renderSaved(); toast('Outfit gelöscht');
  });
});

// Outfit-Bilder für die Übersicht (zwischengespeichert)
const lookCache = new Map();
function savedLook(o) {
  const key = Object.values(o.items).map((id) => { const it = itemById(id); return it ? shapeKey(it) : '-'; }).join('|');
  const c = lookCache.get(o.id);
  if (c && c.key === key) return c.job;
  if (c) c.job.then((u) => u && URL.revokeObjectURL(u));
  const job = composeOutfit(o.items, { width: 480 }).then((cv) => canvasBlob(cv, 'image/jpeg', 0.85)).then((b) => URL.createObjectURL(b)).catch((e) => { console.error(e); lookCache.delete(o.id); return ''; });
  lookCache.set(o.id, { key, job });
  return job;
}

function loadOutfit(o, quiet) {
  if (state.items.length) rememberOutfit();
  let missing = 0;
  state.lock = {};
  for (const cat of CATS) {
    const id = o.items[cat.id], it = id && itemById(id);
    if (id && !it) missing++;
    if (itemsOf(cat.id).length) state.rowsOn[cat.id] = !!it;
    if (it) state.pick[cat.id] = id;
  }
  savePick(); note(o.name);
  if (quiet) return;
  showView('outfit');
  if (missing) toast(missing === 1 ? '1 Teil aus diesem Outfit wurde gelöscht.' : missing + ' Teile aus diesem Outfit wurden gelöscht.');
}

/* ---------- Fenster von unten ---------- */
let sheetBack = null;
function openSheet(id) {
  if (!document.querySelector('.sheet:not([hidden])')) sheetBack = document.activeElement;
  $(id).hidden = false;
  const p = $(id).querySelector('.sheet-panel'); p.scrollTop = 0; p.tabIndex = -1; p.focus({ preventScroll: true });
}
function closeSheet(s) {
  if (s.hidden) return;
  s.hidden = true;
  if (s.id === 'itemSheet') { cutJob++; state.queue = []; state.queueTotal = 0; }
  if (s.id === 'oSheet') saveOName();
  if (!document.querySelector('.sheet:not([hidden])') && sheetBack && sheetBack.isConnected) sheetBack.focus({ preventScroll: true });
}
document.addEventListener('click', (e) => {
  const c = e.target.closest('[data-close]');
  if (c) closeSheet(c.closest('.sheet'));
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const open = [...document.querySelectorAll('.sheet:not([hidden])')].pop();
  if (open) closeSheet(open);
});
// Am Griff nach unten ziehen schließt das Fenster
document.querySelectorAll('.sheet-handle').forEach((h) => {
  const panel = h.parentElement; let y0 = null;
  h.addEventListener('pointerdown', (e) => { y0 = e.clientY; h.setPointerCapture(e.pointerId); });
  h.addEventListener('pointermove', (e) => { if (y0 !== null) panel.style.transform = 'translateY(' + Math.max(0, e.clientY - y0) + 'px)'; });
  const end = (e) => { if (y0 === null) return; const d = e.clientY - y0; y0 = null; panel.style.transform = ''; if (e.type === 'pointerup' && d > 90) closeSheet(h.closest('.sheet')); };
  h.addEventListener('pointerup', end); h.addEventListener('pointercancel', end);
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
    cat: item ? item.cat : (presetCat || (state.view === 'closet' && catById(state.filter) ? state.filter : lastCat)),
    color: item ? item.color || '' : '',
    colorAuto: !item,                                // Farbe darf noch automatisch gesetzt werden
    wann: item ? item.wann || '' : '',
    hell: item ? !!item.hell : false,
  };
  cutJob++;
  $('#itemSheetTitle').textContent = item ? 'Teil bearbeiten' : state.queueTotal > 1 ? 'Teil ' + (state.queueTotal - state.queue.length) + ' von ' + state.queueTotal : 'Neues Teil';
  $('#nameInput').value = item ? item.name || '' : '';
  $('#deleteItemBtn').hidden = !item;
  $('#itemMore').hidden = !item;
  if (item) {
    const n = (item.worn || []).length, d = lastWorn(item);
    $('#wornInfo').textContent = n ? n + '-mal getragen, zuletzt ' + vorTagen(d) : 'Noch nicht getragen';
    $('#washToggle').checked = !!item.wash;
  }
  $('#photoInput').value = ''; $('#photoInput').multiple = !item;
  $('#photoHint').innerHTML = ICON_CAMERA + '<br>Foto aufnehmen oder auswählen' + (item ? '' : '<br><small>Auch mehrere auf einmal</small>');
  $('#cutToggle').checked = state.draft.useCut;
  $('#photoPick').classList.remove('is-working');
  showDraftPhoto();
  setCutStatus('');
  renderCatChips(); renderColorChips(); renderWann();
  openSheet('#itemSheet');
}

let photoJob = 0;
async function showDraftPhoto() {
  const d = state.draft, job = ++photoJob, isCut = !!(d.useCut && d.cut);
  $('#cutRow').hidden = $('#rotateBtn').hidden = !d.orig;
  $('#hellRow').hidden = !isCut; $('#hellToggle').checked = d.hell;
  let blob = isCut ? d.cut : d.orig;
  if (isCut) { try { blob = await polishCut(d.cut, d.cat, d.hell); } catch (e) { console.warn(e); } if (job !== photoJob || d !== state.draft) return; }
  if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = ''; }
  if (blob) previewUrl = URL.createObjectURL(blob);
  setPreview(previewUrl, d.useCut && !!d.cut);
}
$('#hellToggle').addEventListener('change', (e) => { state.draft.hell = e.target.checked; showDraftPhoto(); });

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
  $('#saveItemBtn').textContent = busy ? 'Einen Moment …' : saveLabel();
}
function saveLabel() { return state.queue.length ? 'Speichern und weiter' : 'Speichern'; }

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
    d.cut = cut; d.changed = true; guessColor(d);
    setCutStatus(await touchesEdge(cut) ? 'Fertig, aber das Teil ist am Fotorand abgeschnitten. Mit mehr Abstand wird es schöner.' : 'Fertig, der Hintergrund ist weg');
  } catch (err) {
    console.error(err);
    if (job !== cutJob) return;
    d.useCut = false; $('#cutToggle').checked = false;
    setCutStatus('Hat nicht geklappt – Original wird benutzt');
  } finally {
    if (job === cutJob) { d.busy = false; $('#photoPick').classList.remove('is-working'); $('#saveItemBtn').disabled = false; $('#saveItemBtn').textContent = saveLabel(); }
    if (job === cutJob) showDraftPhoto();
  }
}

$('#cutToggle').addEventListener('change', (e) => {
  const d = state.draft;
  d.useCut = e.target.checked; d.changed = true;
  localStorage.setItem('autoCut', d.useCut ? 'ja' : 'nein');
  if (d.useCut) runCut(); else { cutJob++; d.busy = false; $('#photoPick').classList.remove('is-working'); setCutStatus(''); showDraftPhoto(); }
});

// Farbe vorschlagen, solange noch keine von Hand gewählt wurde
async function guessColor(d) {
  if (!d.colorAuto) return;
  try {
    const c = await dominantColor(d.useCut && d.cut ? d.cut : d.orig, !!(d.useCut && d.cut));
    if (d !== state.draft || !d.colorAuto) return;
    d.color = c; renderColorChips();
  } catch (e) { console.warn(e); }
}

async function touchesEdge(blob) {
  const img = await loadImage(blob);
  try { const c = canvasOf(img.naturalWidth, img.naturalHeight); c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0); const s = croppedSides(c); return s.left || s.right; } finally { freeImage(img); }
}

$('#rotateBtn').addEventListener('click', async () => {
  const d = state.draft;
  if (!d.orig || d.busy) return;
  try {
    d.orig = await rotated(d.orig, 'image/jpeg');
    if (d.cut) d.cut = await rotated(d.cut, 'image/png');
    d.changed = true; showDraftPhoto();
  } catch (e) { console.error(e); toast('Drehen hat nicht geklappt.'); }
});
async function rotated(blob, type) {
  const img = await loadImage(blob);
  try {
    const c = document.createElement('canvas'); c.width = img.naturalHeight; c.height = img.naturalWidth;
    const ctx = c.getContext('2d'); ctx.translate(c.width, 0); ctx.rotate(Math.PI / 2); ctx.drawImage(img, 0, 0);
    return await canvasBlob(c, type, 0.9);
  } finally { freeImage(img); }
}

function renderCatChips() {
  const box = $('#catChips');
  box.textContent = '';
  for (const id of CAT_PICK_ORDER) {
    const c = el('button', 'chip' + (state.draft.cat === id ? ' is-on' : ''), catById(id).name);
    c.type = 'button'; c.setAttribute('aria-pressed', state.draft.cat === id);
    c.addEventListener('click', () => { state.draft.cat = id; renderCatChips(); if (state.draft.useCut && state.draft.cut) showDraftPhoto(); });
    box.appendChild(c);
  }
}
function renderWann() {
  const box = $('#wannChips');
  box.textContent = '';
  for (const [id, name] of WANN) {
    const c = el('button', 'chip' + (state.draft.wann === id ? ' is-on' : ''), name);
    c.type = 'button'; c.setAttribute('aria-pressed', state.draft.wann === id);
    c.addEventListener('click', () => { state.draft.wann = id; renderWann(); });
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
  none.addEventListener('click', () => { state.draft.color = ''; state.draft.colorAuto = false; renderColorChips(); });
  box.appendChild(none);
  for (const [name, hex] of COLORS) {
    const c = document.createElement('button');
    c.type = 'button';
    c.className = 'color' + (state.draft.color === name ? ' is-on' : '');
    c.style.background = hex;
    c.title = name; c.setAttribute('aria-label', name);
    c.addEventListener('click', () => { state.draft.color = name; state.draft.colorAuto = false; renderColorChips(); });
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

async function takePhoto(file) {
  const d = state.draft;
  $('#photoHint').innerHTML = '<span class="spinner"></span><br>Foto wird vorbereitet …';
  try {
    d.orig = await shrinkPhoto(file);
    d.cut = null; d.changed = true; d.busy = false;
    cutJob++;
    showDraftPhoto();
    if (!d.useCut) guessColor(d);
    runCut();
  } catch (err) {
    console.error(err);
    toast('Dieses Foto konnte nicht gelesen werden.');
    $('#photoHint').innerHTML = ICON_CAMERA + '<br>Foto aufnehmen oder auswählen';
  }
}
$('#photoInput').addEventListener('change', (e) => {
  const files = [...(e.target.files || [])];
  if (!files.length) return;
  if (!state.editing && files.length > 1) {
    state.queueTotal = files.length; state.queue = files.slice(1);
    $('#itemSheetTitle').textContent = 'Teil 1 von ' + files.length;
  }
  takePhoto(files[0]);
});

$('#itemForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const d = state.draft;
  const editing = state.editing;
  if (d.busy) return;
  if (!d.orig) { toast('Wähl zuerst ein Foto aus.'); return; }
  if (!d.cat) { toast('Wähl noch eine Kategorie aus.'); return; }
  const now = Date.now();
  const item = editing ? Object.assign({}, editing) : { id: uid(), created: now };
  item.cat = d.cat;
  item.name = $('#nameInput').value.trim();
  item.color = d.color;
  item.wann = d.wann;
  if (editing) item.wash = $('#washToggle').checked;
  item.orig = d.orig;
  item.cut = d.cut || null;
  item.cutout = !!(d.useCut && d.cut);
  item.hell = d.hell;
  item.blob = item.cutout ? item.cut : item.orig;
  item.polish = 0;
  if (item.cutout) { try { item.blob = await polishCut(item.cut, item.cat, item.hell); item.polish = POLISH; } catch (err) { console.warn(err); } }
  item.updated = now;
  try {
    await DB.put('items', item);
  } catch (err) {
    console.error(err);
    toast('Speichern hat nicht geklappt. Ist der Speicher voll?');
    return;
  }
  const i = state.items.findIndex((x) => x.id === item.id);
  if (i >= 0) state.items[i] = item; else state.items.push(item);
  if (!editing) {
    lastCat = d.cat; localStorage.setItem('lastCat', lastCat);
    state.pick[d.cat] = item.id; state.rowsOn[d.cat] = true; state.cat = d.cat; savePick();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  }
  toast(editing ? 'Gespeichert' : catById(d.cat).one + ' hinzugefügt');
  if (!editing && state.queue.length) { // nächstes Foto aus der Auswahl
    const next = state.queue.shift();
    openItemSheet(null, d.cat);
    takePhoto(next);
    return;
  }
  closeSheet($('#itemSheet'));
  render();
});

$('#itemOutfit').addEventListener('click', () => {
  const it = state.editing;
  closeSheet($('#itemSheet'));
  state.lock = { [it.cat]: true }; state.pick[it.cat] = it.id; state.rowsOn[it.cat] = true; state.cat = it.cat;
  showView('outfit');
  suggest();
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
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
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

// Zeichnet ein Outfit so, wie es auf der Bühne liegt
async function composeOutfit(pick, opts) {
  const W = (opts && opts.width) || 1080, H = Math.round(W * 1.25), s = W / 1080;
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(W / 2, H * 0.4, 0, W / 2, H * 0.4, H * 0.75);
  g.addColorStop(0, '#7b9081'); g.addColorStop(0.55, '#5f7567'); g.addColorStop(1, '#3a4b41');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  try {
    const pw = W * 0.5, pl = await plantImages();
    ctx.globalAlpha = 0.8;
    ctx.drawImage(pl.tr, W - pw * 0.8, -pw * 0.16, pw, pw);
    ctx.drawImage(pl.bl, -pw * 0.2, H - pw * 0.84, pw, pw);
    ctx.globalAlpha = 1;
  } catch (e) { ctx.globalAlpha = 1; }

  const items = {}, imgs = {}; let puppe = null;
  for (const c of CATS) { const it = itemById(pick[c.id]); if (it) items[c.id] = it; }
  try {
    for (const c of Object.keys(items)) {
      imgs[c] = await loadImage(items[c].blob);
      await shapeOf(items[c]);
    }
    const { boxes, doll } = dress(items);
    puppe = await loadImage(new Blob([dollSvg(doll)], { type: 'image/svg+xml' }));
    const name = opts && opts.name, pad = 34 * s, foot = name ? 78 * s : 0;
    const bw = Math.min(W - 2 * pad, (H - 2 * pad - foot) / FIG_H), x0 = (W - bw) / 2, y0 = pad;
    ctx.drawImage(puppe, x0, y0, bw, bw * FIG_H);
    for (const b of boxes.sort((p, q) => p.z - q.z)) {
      const x = x0 + b.x * bw, y = y0 + b.y * bw, w = b.w * bw, h = b.h * bw;
      ctx.save();
      ctx.shadowColor = 'rgba(8,18,12,0.45)'; ctx.shadowBlur = 34 * s; ctx.shadowOffsetY = 14 * s;
      if (!items[b.cat].cutout) {
        roundRect(ctx, x, y, w, h, 30 * s); ctx.fillStyle = '#2b3a31'; ctx.fill();
        ctx.shadowColor = 'transparent'; ctx.clip();
      }
      if (b.clip) { ctx.beginPath(); ctx.rect(x + b.clip[0] * w, y - h, w * (1 - b.clip[0] - b.clip[1]), h * 3); ctx.clip(); }
      ctx.drawImage(imgs[b.cat], x, y, w, h);
      ctx.restore();
    }
    if (name) {
      ctx.fillStyle = '#f3f6f2'; ctx.textAlign = 'center';
      let px = 54 * s;
      const font = () => { ctx.font = '700 ' + Math.round(px) + 'px Archivo, sans-serif'; };
      font(); while (ctx.measureText(name).width > W - 2 * pad && px > 20 * s) { px -= 2 * s; font(); }
      ctx.fillText(name, W / 2, H - 40 * s);
    }
  } finally { Object.values(imgs).forEach(freeImage); freeImage(puppe); }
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
  if (!Object.keys(pick).length) { toast('Wähl zuerst mindestens ein Teil aus.'); return; }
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
let previewLook = '';
$('#saveOutfitBtn').addEventListener('click', async () => {
  const pick = currentOutfit();
  if (!Object.keys(pick).length) { toast('Wähl zuerst mindestens ein Teil aus.'); return; }
  const prev = $('#outfitPreview');
  prev.textContent = '';
  $('#outfitName').value = '';
  openSheet('#outfitSheet');
  try {
    const canvas = await composeOutfit(pick, { width: 540 });
    if (previewLook) URL.revokeObjectURL(previewLook);
    previewLook = URL.createObjectURL(await canvasBlob(canvas, 'image/jpeg', 0.88));
    const img = el('img'); img.src = previewLook; img.alt = 'Vorschau';
    prev.replaceChildren(img);
  } catch (err) { console.error(err); }
});

$('#outfitForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pick = currentOutfit();
  const name = $('#outfitName').value.trim() ||
    'Outfit vom ' + new Date().toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
  const o = { id: uid(), name, items: pick, created: Date.now() };
  try { await DB.put('outfits', o); } catch (err) { console.error(err); toast('Speichern hat nicht geklappt. Ist der Speicher voll?'); return; }
  state.outfits.push(o);
  closeSheet($('#outfitSheet'));
  toast('Outfit gespeichert');
});

/* ---------- Mehr: Sicherung ---------- */
function backupDue() { // ab 5 Teilen, wenn seit 30 Tagen nichts gesichert wurde
  if (state.items.length < 5) return false;
  const last = Number(localStorage.getItem('lastBackup')) || 0;
  return Date.now() - last > 30 * 864e5 && state.items.some((i) => (i.updated || i.created) > last);
}
async function openMenu() {
  openSheet('#menuSheet');
  resetExport();
  const last = Number(localStorage.getItem('lastBackup'));
  $('#backupInfo').textContent = last ? 'Letzte Sicherung: ' + vorTagen(daysSince(iso(new Date(last)))) : 'Du hast noch keine Sicherung gemacht.';
  let txt = state.items.length + ' Teile, ' + state.outfits.length + ' Outfits';
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      txt += ', ' + (est.usage / 1048576).toFixed(0) + ' MB belegt';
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
let exportFile = null;
function resetExport() { exportFile = null; $('#exportBtn').textContent = 'Sicherung erstellen'; $('#exportBtn').disabled = false; }

// Zwei Schritte, weil iPhone und iPad das Teilen-Menü nur direkt nach einem Tippen öffnen
$('#exportBtn').addEventListener('click', async () => {
  const btn = $('#exportBtn');
  if (exportFile) {
    if (navigator.canShare && navigator.canShare({ files: [exportFile] })) {
      try { await navigator.share({ files: [exportFile] }); } catch (e) { if (e.name === 'AbortError') return; download(exportFile); }
    } else download(exportFile);
    localStorage.setItem('lastBackup', Date.now());
    $('#backupInfo').textContent = 'Letzte Sicherung: heute';
    resetExport(); render();
    return;
  }
  btn.disabled = true; btn.textContent = 'Sicherung wird erstellt …';
  try {
    // Stück für Stück zusammensetzen, damit auch viele Fotos in den Speicher passen
    const parts = ['{"app":"kleiderschrank","version":3,"exported":' + Date.now() + ',"outfits":' + JSON.stringify(state.outfits) + ',"items":['];
    for (let i = 0; i < state.items.length; i++) {
      const it = state.items[i], copy = Object.assign({}, it);
      for (const k of BLOB_KEYS) {
        delete copy[k];
        if (k === 'blob' && (it.cutout ? it.cut : it.orig)) continue; // steckt schon in cut oder orig
        if (it[k] instanceof Blob) copy[k + 'Data'] = await blobToDataUrl(it[k]);
      }
      parts.push(new Blob([(i ? ',' : '') + JSON.stringify(copy)]));
    }
    parts.push(']}');
    exportFile = new File(parts, 'kleiderschrank-' + iso() + '.json', { type: 'application/json' });
    btn.disabled = false;
    btn.textContent = 'Jetzt sichern (' + Math.max(1, Math.round(exportFile.size / 1048576)) + ' MB)';
  } catch (err) { console.error(err); resetExport(); toast('Die Sicherung konnte nicht erstellt werden.'); }
});
function download(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 8000);
}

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
      if (!item.blob) { item.blob = item.cutout ? item.cut : item.orig; item.polish = 0; } // wird danach neu ausgebessert
      if (!item.blob) continue;
      await DB.put('items', item);
      n++;
    }
    for (const o of data.outfits || []) if (o.id && o.items) await DB.put('outfits', o);
    await loadAll(); lookCache.clear(); learnColors(); polishAll();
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
  state.items = ((await DB.all('items')) || []).filter((i) => catById(i.cat) && i.blob);
  state.outfits = (await DB.all('outfits')) || [];
}

document.querySelectorAll('.tab[data-view]').forEach((t) => t.addEventListener('click', () => showView(t.dataset.view)));
document.querySelectorAll('[data-action="add"]').forEach((b) => b.addEventListener('click', () => openItemSheet(null)));
$('#tabMenu').addEventListener('click', openMenu);

(async function start() {
  try {
    await DB.open();
    await loadAll();
  } catch (err) {
    console.error(err);
    toast('Speicher nicht verfügbar. Bist du im privaten Modus?');
  }
  // Heute geplantes Outfit einmal am Tag von selbst hinlegen
  const today = iso(), plan = outfitOn(today);
  if (plan && localStorage.getItem('planGezeigt') !== today) {
    localStorage.setItem('planGezeigt', today);
    loadOutfit(plan, true); note('Für heute geplant: ' + plan.name);
  } else if (state.items.length > 1 && !localStorage.getItem('kannWischen')) note('Wisch auf einem Teil nach links oder rechts');
  render();
  polishAll().then(learnColors);
  if (wetter.art === 'auto' && wetter.lat && Date.now() - (wetter.when || 0) > 36e5) fetchWeather().then(renderWeather).catch((e) => console.warn(e));
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
  }
})();
