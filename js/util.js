// Utilidades compartidas: base de datos local, ajustes, formato, modales.

// ---------------------------------------------------------------- IndexedDB
const DB_NAME = 'tradenote';
let _db;
function openDB() {
  if (_db) return Promise.resolve(_db);
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('trades')) db.createObjectStore('trades', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('images')) db.createObjectStore('images', { keyPath: 'id' });
    };
    r.onsuccess = () => { _db = r.result; res(_db); };
    r.onerror = () => rej(r.error);
  });
}
function tx(store, mode, fn) {
  return openDB().then(db => new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    const out = fn(s);
    t.oncomplete = () => res(out && 'result' in out ? out.result : out);
    t.onerror = () => rej(t.error);
  }));
}
const local = {
  all: store => tx(store, 'readonly', s => s.getAll()),
  get: (store, id) => tx(store, 'readonly', s => s.get(id)),
  put: (store, obj) => tx(store, 'readwrite', s => s.put(obj)),
  del: (store, id) => tx(store, 'readwrite', s => s.delete(id)),
};

// Dónde vive el diario: en el PC (carpeta datos/ con TradeNote abierto) y, si no, en este navegador.
let SERVER = null;
export async function hasServer() {
  if (SERVER !== null) return SERVER;
  if (!location.protocol.startsWith('http')) return (SERVER = false);
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 2500);
    const r = await fetch('/api/health', { cache: 'no-store', signal: ctl.signal });
    clearTimeout(t);
    SERVER = r.ok && (r.headers.get('content-type') || '').includes('json');
  } catch { SERVER = false; }
  return SERVER;
}

// ---------------------------------------------------------------- selección de almacén
let BACKEND = null; // 'server' | 'local'
async function backend() {
  if (BACKEND) return BACKEND;
  if (await hasServer()) {
    try {
      const r = await fetch('/api/store/trades', { cache: 'no-store' });
      if (r.ok) { const { trades } = await r.json(); if (!trades.length) await migrateLocal(); return (BACKEND = 'server'); }
    } catch {}
  }
  return (BACKEND = 'local');
}
async function migrateLocal() {
  try {
    const lt = await local.all('trades');
    if (!lt.length) return;
    for (const t of lt) {
      for (const iid of t.images || []) {
        const im = await local.get('images', iid);
        if (im) await fetch('/api/store/images/' + iid, { method: 'PUT', headers: { 'Content-Type': im.blob.type || 'image/webp' }, body: im.blob });
      }
      await fetch('/api/store/trades/' + t.id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(t) });
    }
  } catch (e) { console.warn('migración', e); }
}
const ok = r => { if (!r.ok) throw new Error('El servidor no guardó el cambio'); return r; };
let mirror = null; // copia en memoria para no pedir la lista en cada get()
export const db = {
  async all(store) {
    const b = await backend();
    if (b === 'local') return local.all(store);
    if (store !== 'trades') return [];
    try {
      const { trades } = await (await fetch('/api/store/trades', { cache: 'no-store' })).json();
      localStorage.setItem('tradenote.tradesMirror', JSON.stringify(trades));
      return (mirror = trades);
    } catch { return JSON.parse(localStorage.getItem('tradenote.tradesMirror') || '[]'); }
  },
  async get(store, id) {
    const b = await backend();
    if (b === 'local') return local.get(store, id);
    if (store === 'trades') return (mirror || (await db.all('trades'))).find(t => t.id === id);
    const r = await fetch('/api/store/images/' + id);
    return r.ok ? { id, blob: await r.blob() } : undefined;
  },
  async put(store, obj) {
    const b = await backend();
    if (b === 'local') return local.put(store, obj);
    if (store === 'trades') {
      if (mirror) { const i = mirror.findIndex(t => t.id === obj.id); i >= 0 ? (mirror[i] = obj) : mirror.push(obj); }
      return ok(await fetch('/api/store/trades/' + obj.id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj) }));
    }
    return ok(await fetch('/api/store/images/' + obj.id, { method: 'PUT', headers: { 'Content-Type': obj.blob.type || 'image/webp' }, body: obj.blob }));
  },
  async del(store, id) {
    const b = await backend();
    if (b === 'local') return local.del(store, id);
    if (store === 'trades' && mirror) mirror = mirror.filter(t => t.id !== id);
    return ok(await fetch(`/api/store/${store}/${id}`, { method: 'DELETE' }));
  },
  async imageURL(id) {
    const b = await backend();
    if (b === 'server') return '/api/store/images/' + id;
    const r = await local.get('images', id);
    return r ? URL.createObjectURL(r.blob) : '';
  },
  isShared: async () => (await backend()) !== 'local',
  where: backend,
};

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// ---------------------------------------------------------------- ajustes
const SKEY = 'tradenote.settings';
const DEFAULTS = {
  currency: 'USD',
  startBalance: 0,
  currencies: ['USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'NZD', 'CHF', 'CNY'],
  impacts: ['High', 'Medium'],
  setups: ['Ruptura', 'Pullback', 'Reversión', 'Rango', 'Noticia', 'Tendencia'],
  mt5Poll: 5,
};
export function settings() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SKEY) || '{}') }; }
  catch { return { ...DEFAULTS }; }
}
export function saveSettings(patch) {
  const s = { ...settings(), ...patch };
  localStorage.setItem(SKEY, JSON.stringify(s));
  return s;
}
export function store(key, val) {
  const k = 'tradenote.' + key;
  if (val === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  localStorage.setItem(k, JSON.stringify(val));
  return val;
}

// ---------------------------------------------------------------- API local
export async function api(path, timeout = 20000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(path, { signal: ctl.signal, cache: 'no-store' });
    const j = await r.json();
    if (!r.ok && !j.events) throw new Error(j.error || r.statusText);
    return j;
  } finally { clearTimeout(t); }
}

// ---------------------------------------------------------------- formato
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function num(v, d = 2) {
  if (v === null || v === undefined || v === '' || isNaN(v)) return '–';
  return Number(v).toLocaleString('es-CO', { minimumFractionDigits: d, maximumFractionDigits: d });
}
export function money(v, cur = settings().currency) {
  if (v === null || v === undefined || isNaN(v)) return '–';
  const s = Math.abs(v).toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (v < 0 ? '-' : v > 0 ? '+' : '') + (cur === 'USD' ? '$' : '') + s + (cur !== 'USD' ? ' ' + cur : '');
}
export const cls = v => (v > 0 ? 'up' : v < 0 ? 'down' : '');
export const TZ_ET = 'America/New_York';
export const TZ_CO = 'America/Bogota';
export function fmtTime(d, tz) {
  return new Intl.DateTimeFormat('es-CO', { hour: '2-digit', minute: '2-digit', hour12: tz === TZ_CO, timeZone: tz }).format(d);
}
export function fmtDate(d, opts = { weekday: 'long', day: 'numeric', month: 'long' }, tz = TZ_CO) {
  return new Intl.DateTimeFormat('es-CO', { ...opts, timeZone: tz }).format(d);
}
// clave de dia YYYY-MM-DD en una zona horaria
export function dayKey(d, tz = TZ_CO) {
  const p = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: tz }).format(d);
  return p;
}
export function localInput(d = new Date()) {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 16);
}

// ---------------------------------------------------------------- UI
export function toast(msg, ms = 2600) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), ms);
}
export function modal(html, { onClose } = {}) {
  const root = document.getElementById('modalRoot');
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal">${html}</div>`;
  const close = () => { bg.remove(); document.removeEventListener('keydown', onKey); onClose && onClose(); };
  const onKey = e => { if (e.key === 'Escape' && !document.querySelector('.lightbox')) close(); };
  bg.addEventListener('mousedown', e => { if (e.target === bg) close(); });
  bg.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
  document.addEventListener('keydown', onKey);
  root.appendChild(bg);
  return { el: bg.querySelector('.modal'), close };
}
export function lightbox(src) {
  const lb = document.createElement('div');
  lb.className = 'lightbox';
  lb.innerHTML = `<img src="${src}" alt="">`;
  const close = () => { lb.remove(); document.removeEventListener('keydown', k); };
  const k = e => { if (e.key === 'Escape') close(); };
  lb.addEventListener('click', close);
  document.addEventListener('keydown', k);
  document.body.appendChild(lb);
}
export function h(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

// mini gráfico de línea en canvas
export function lineChart(canvas, values, { color = '#f5b301', fill = true, zero = true } = {}) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, hgt = canvas.clientHeight;
  canvas.width = w * dpr; canvas.height = hgt * dpr;
  const c = canvas.getContext('2d');
  c.scale(dpr, dpr);
  c.clearRect(0, 0, w, hgt);
  if (values.length < 2) {
    c.fillStyle = '#6f675c'; c.font = '13px sans-serif'; c.fillText('Sin datos suficientes', 10, hgt / 2);
    return;
  }
  let min = Math.min(...values), max = Math.max(...values);
  if (zero) { min = Math.min(min, 0); max = Math.max(max, 0); }
  if (max === min) { max += 1; min -= 1; }
  const pad = 8;
  const X = i => pad + (i / (values.length - 1)) * (w - pad * 2);
  const Y = v => pad + (1 - (v - min) / (max - min)) * (hgt - pad * 2);
  if (zero && min < 0 && max > 0) {
    c.strokeStyle = '#3a332a'; c.setLineDash([4, 4]); c.beginPath(); c.moveTo(pad, Y(0)); c.lineTo(w - pad, Y(0)); c.stroke(); c.setLineDash([]);
  }
  c.beginPath();
  values.forEach((v, i) => (i ? c.lineTo(X(i), Y(v)) : c.moveTo(X(i), Y(v))));
  c.strokeStyle = color; c.lineWidth = 2; c.stroke();
  if (fill) {
    c.lineTo(X(values.length - 1), hgt - pad); c.lineTo(X(0), hgt - pad); c.closePath();
    const g = c.createLinearGradient(0, 0, 0, hgt);
    g.addColorStop(0, color + '55'); g.addColorStop(1, color + '00');
    c.fillStyle = g; c.fill();
  }
}

export function blobToDataURL(blob) {
  return new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
}
export async function dataURLToBlob(u) { return (await fetch(u)).blob(); }

// reduce imágenes enormes (capturas 4K) para no llenar el almacenamiento
export async function shrinkImage(file, maxW = 2400) {
  try {
    const bmp = await createImageBitmap(file);
    if (bmp.width <= maxW) return file;
    const r = maxW / bmp.width;
    const cv = document.createElement('canvas');
    cv.width = maxW; cv.height = Math.round(bmp.height * r);
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    return await new Promise(res => cv.toBlob(res, 'image/webp', 0.9));
  } catch { return file; }
}
