// Macro global: lo que mueve las bolsas de Nueva York, Europa y Asia.
import { api, store, esc, num, modal, toast, lineChart, fmtDate, fmtTime, dayKey, TZ_CO, hasServer, staticData } from './util.js';
import { FED_DECISIONS, ECB_DECISIONS, BOJ_DECISIONS } from './events-kb.js';

// Valores iniciales verificados el 18-dic-2026. Todos se pueden editar desde la app.
const DEFAULT_MACRO = {
  updated: '2026-12-18',
  regions: {
    us: {
      name: 'Estados Unidos', bolsa: 'Nueva York', bank: 'Fed', rate: '4,00–4,25%', rateNote: 'subió 25 pb el 9-dic; el dot plot anticipa 2 alzas más en 2027',
      ind: [
        ['Inflación (IPC)', '3,7%', 'nov · subyacente 2,9%'],
        ['Desempleo', '4,0%', 'nov · nóminas −6 mil'],
        ['PIB', '+4,3%', '3T anualizado'],
        ['PCE', '3,8%', 'oct'],
      ],
      read: 'Economía fuerte con inflación alta: la Fed volvió a subir y anticipa más alzas. Tasas altas presionan las valoraciones (sobre todo Nasdaq) y sostienen el dólar; el mercado laboral empieza a enfriarse.',
      indices: ['^GSPC', '^IXIC', '^DJI'],
    },
    eu: {
      name: 'Eurozona', bolsa: 'Europa', bank: 'BCE', rate: '2,75%', rateNote: 'tasa de depósito; subió 25 pb el 17-dic',
      ind: [
        ['Inflación (IPCA)', '3,7%', 'nov preliminar · oct 4,0%'],
        ['PIB', '+0,4%', '3T trimestral'],
      ],
      read: 'Inflación lejos del 2% y crecimiento modesto: el BCE sube tasas aunque podría estar cerca del final del ciclo. El DAX y el Euro Stoxx dependen del precio de la energía y de la demanda china.',
      indices: ['^STOXX50E', '^GDAXI', '^FTSE'],
    },
    asia: {
      name: 'Asia', bolsa: 'Tokio · Hong Kong · Shanghái', bank: 'BoJ', rate: '1,50%', rateNote: 'alza esperada a 1,50% el 18-dic (desde 1,25%); verificar el anuncio',
      ind: [
        ['China PIB', '+4,5%', '3T anual'],
        ['China IPC', '0,6%', 'nov · IPP +5,3%'],
        ['Japón inflación', '≈2%', 'subyacente, en la meta del BoJ'],
      ],
      read: 'Japón normaliza: alzas del BoJ fortalecen el yen y pueden frenar al Nikkei y desarmar carry trades. China crece por exportaciones con consumo débil; sus estímulos mueven metales, petróleo y bolsas de Hong Kong.',
      indices: ['^N225', '^HSI', '000001.SS'],
    },
  },
  note: '',
};

export function macroData() {
  const saved = store('macroGlobal');
  return saved ? { ...DEFAULT_MACRO, ...saved, regions: { ...DEFAULT_MACRO.regions, ...(saved.regions || {}) } } : structuredClone(DEFAULT_MACRO);
}
function saveMacro(m) { store('macroGlobal', m); }

export const QNAMES = {
  '^GSPC': 'S&P 500', '^IXIC': 'Nasdaq', '^DJI': 'Dow Jones', '^VIX': 'VIX', '^STOXX50E': 'Euro Stoxx 50', '^GDAXI': 'DAX',
  '^FTSE': 'FTSE 100', '^N225': 'Nikkei 225', '^HSI': 'Hang Seng', '000001.SS': 'Shanghái', 'DX-Y.NYB': 'DXY', '^TNX': 'Bono EE.UU. 10a',
  'GC=F': 'Oro', 'CL=F': 'Petróleo WTI', 'EURUSD=X': 'EUR/USD', 'JPY=X': 'USD/JPY', 'BTC-USD': 'Bitcoin',
};
const TAPE = ['DX-Y.NYB', '^TNX', '^VIX', 'GC=F', 'CL=F', 'EURUSD=X', 'JPY=X', 'BTC-USD'];

let quotes = null;
export async function loadQuotes(force = false) {
  const c = store('quotesCache');
  if (!force && c && Date.now() - c.t < 90 * 1000) return (quotes = c.v);
  try {
    const v = (await hasServer()) ? await api('/api/quotes') : await staticData('quotes');
    store('quotesCache', { t: Date.now(), v });
    return (quotes = v);
  } catch { return (quotes = c?.v || null); }
}

// ---------------------------------------------------------------- sesiones
const SESSIONS = [
  { key: 'asia', name: 'Tokio', tz: 'Asia/Tokyo', open: [9, 0], close: [15, 30] },
  { key: 'eu', name: 'Londres / Fráncfort', tz: 'Europe/London', open: [8, 0], close: [16, 30] },
  { key: 'us', name: 'Nueva York', tz: 'America/New_York', open: [9, 30], close: [16, 0] },
];
function localHM(tz, d = new Date()) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false }).formatToParts(d);
  const g = t => p.find(x => x.type === t).value;
  return { h: +g('hour') % 24, m: +g('minute'), wd: g('weekday') };
}
export function sessionStatus() {
  return SESSIONS.map(s => {
    const { h, m, wd } = localHM(s.tz);
    const mins = h * 60 + m, o = s.open[0] * 60 + s.open[1], c = s.close[0] * 60 + s.close[1];
    const weekend = wd === 'Sat' || wd === 'Sun';
    const open = !weekend && mins >= o && mins < c;
    // hora de apertura/cierre expresada en Colombia
    const toCO = ([hh, mm]) => {
      const now = new Date();
      const offset = (localHM(s.tz, now).h * 60 + localHM(s.tz, now).m) - (localHM(TZ_CO, now).h * 60 + localHM(TZ_CO, now).m);
      let t = hh * 60 + mm - offset; t = ((t % 1440) + 1440) % 1440;
      return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
    };
    return { ...s, isOpen: open, weekend, coOpen: toCO(s.open), coClose: toCO(s.close) };
  });
}

// ---------------------------------------------------------------- próximas reuniones
function daysUntil(iso) {
  const today = new Date(dayKey(new Date()) + 'T00:00:00');
  return Math.round((new Date(iso + 'T00:00:00') - today) / 86400000);
}
export function nextMeetings() {
  const t = dayKey(new Date());
  const nx = (name, list) => { const d = list.find(x => x >= t); return d ? { name, date: d, days: daysUntil(d) } : null; };
  return [nx('Fed', FED_DECISIONS), nx('BCE', ECB_DECISIONS), nx('BoJ', BOJ_DECISIONS)].filter(Boolean);
}
export const shortDate = iso => fmtDate(new Date(iso + 'T12:00:00'), { day: 'numeric', month: 'short' });

// ---------------------------------------------------------------- resumen breve
const qtxt = (sym, q = quotes) => {
  const x = q?.quotes?.[sym];
  if (!x || x.chg == null) return '';
  return `${QNAMES[sym]} <b class="${x.chg >= 0 ? 'up' : 'down'}">${x.chg >= 0 ? '+' : ''}${num(x.chg, 2)}%</b>`;
};
export function macroBrief(q = quotes) {
  const m = macroData();
  const R = m.regions;
  const line = (r, idx) => {
    const mk = idx.map(s => qtxt(s, q)).filter(Boolean).join(', ');
    return `<b>${esc(r.bolsa)}</b> · ${esc(r.bank)} ${esc(r.rate)}. ${esc(r.read.split('.')[0])}.${mk ? ` <span class="muted">Hoy: ${mk}.</span>` : ''}`;
  };
  return [line(R.us, ['^GSPC', '^IXIC']), line(R.eu, ['^GDAXI']), line(R.asia, ['^N225', '^HSI'])];
}

// ---------------------------------------------------------------- vista
const qcard = (sym, q) => {
  const x = q?.quotes?.[sym];
  const dec = sym === '^TNX' ? 3 : sym.endsWith('=X') ? 4 : 2;
  if (!x) return `<div class="qt"><div class="k">${QNAMES[sym]}</div><div class="v dim">–</div></div>`;
  return `<div class="qt" data-sym="${esc(sym)}"><div class="k">${QNAMES[sym]}</div>
    <div class="v">${num(x.price, dec)}${sym === '^TNX' ? '%' : ''}</div>
    <div class="c ${x.chg >= 0 ? 'up' : 'down'}">${x.chg == null ? '' : (x.chg >= 0 ? '+' : '') + num(x.chg, 2) + '%'}</div>
    <canvas class="mini"></canvas></div>`;
};

export async function renderMacro(view) {
  view.innerHTML = `<div class="muted">Cargando…</div>`;
  const q = await loadQuotes();
  const m = macroData();
  const ses = sessionStatus();
  const meets = nextMeetings();
  const region = (k, r) => {
    const s = ses.find(x => x.key === k);
    const mt = meets.find(x => x.name === r.bank);
    return `<div class="card big region">
      <div class="row"><div><div class="section-title" style="margin:0">${esc(r.bolsa)}</div><h3 style="margin:4px 0 0">${esc(r.name)}</h3></div><span class="spacer"></span>
        ${s ? `<span class="chip ${s.isOpen ? 'on' : ''}">${s.isOpen ? '● abierta' : 'cerrada'} · ${s.coOpen}–${s.coClose} Col.</span>` : ''}</div>
      <div class="qgrid" style="margin-top:14px">${r.indices.map(sym => qcard(sym, q)).join('')}</div>
      <div class="rate"><div><span class="muted">${esc(r.bank)}</span> <b class="mono" style="font-size:20px">${esc(r.rate)}</b></div>
        <div class="dim" style="font-size:13px">${esc(r.rateNote)}${mt ? ` · próxima decisión ${shortDate(mt.date)} (${mt.days === 0 ? 'hoy' : 'en ' + mt.days + ' días'})` : ''}</div></div>
      <div class="kv" style="margin-top:12px">${r.ind.map(([k2, v, s2]) => `<span>${esc(k2)} <span class="dim" style="font-size:12px">${esc(s2)}</span></span><span class="v">${esc(v)}</span>`).join('')}</div>
      <p class="brief" style="color:var(--amber);font-size:15px;margin-bottom:0">${esc(r.read)}</p>
    </div>`;
  };
  view.innerHTML = `
    <div class="page-head"><div><h1 class="page-title">Mercados</h1><p class="page-sub">Lo que mueve a Nueva York, Europa y Asia · ${ses.map(s => `<span class="${s.isOpen ? 'up' : ''}">${s.isOpen ? '●' : '○'} ${s.name.split(' ')[0]}</span>`).join(' &nbsp;')}</p></div><span class="spacer"></span>
      <button class="btn ghost sm" id="qRef" title="Actualizar">↻</button><button class="btn sm" id="mEdit">Editar datos</button></div>

    <div class="card"><div class="row" style="margin-bottom:14px"><div class="section-title" style="margin:0">Termómetro</div><span class="spacer"></span><span class="dim" style="font-size:12px">${q ? esc(q.source || '') + (q.stale ? ' · copia guardada' : '') : ''}</span></div>
      ${q ? `<div class="qgrid tape">${TAPE.map(sym => qcard(sym, q)).join('')}</div>`
      : `<div class="notice">No se pudieron cargar cotizaciones. Revisa tu conexión.</div>`}
    </div>

    <div class="grid g3" style="margin-top:14px">${region('us', m.regions.us)}${region('eu', m.regions.eu)}${region('asia', m.regions.asia)}</div>

    ${m.note ? `<div class="card" style="margin-top:14px"><div class="section-title">Mi lectura</div><p class="brief" style="margin:0">${esc(m.note)}</p></div>` : ''}

    <div class="card" style="margin-top:14px"><div class="section-title">Cómo leerlo</div>
      <p class="muted" style="margin:0;line-height:1.6">Las bolsas suben con crecimiento fuerte e inflación controlada, y sufren cuando la inflación obliga a subir tasas. Vigila el
      <b>bono a 10 años</b> (si sube rápido, presiona al Nasdaq), el <b>DXY</b> (dólar fuerte = presión en oro y emergentes), el <b>VIX</b> (miedo; &gt;20 = mercado nervioso)
      y el <b>USD/JPY</b> (un yen que se fortalece de golpe suele arrastrar al Nikkei). Datos macro editados por última vez: ${esc(m.updated)}.</p>
      <div class="row" style="gap:16px;margin-top:10px">
        <a href="https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm" target="_blank" rel="noopener">Fed</a>
        <a href="https://www.bls.gov/schedule/news_release/" target="_blank" rel="noopener">BLS (IPC, empleo)</a>
        <a href="https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html" target="_blank" rel="noopener">BCE</a>
        <a href="https://ec.europa.eu/eurostat/news/euro-indicators" target="_blank" rel="noopener">Eurostat</a>
        <a href="https://www.boj.or.jp/en/mopo/mpmsche_minu/index.htm" target="_blank" rel="noopener">BoJ</a>
        <a href="https://www.stats.gov.cn/english/PressRelease/" target="_blank" rel="noopener">China NBS</a>
      </div></div>`;

  view.querySelectorAll('.qt[data-sym]').forEach(el => {
    const x = q.quotes[el.dataset.sym];
    if (x?.spark?.length > 1) lineChart(el.querySelector('canvas'), x.spark, { zero: false, fill: false, color: x.chg >= 0 ? '#3ddc84' : '#ff5b5b' });
  });
  view.querySelector('#qRef').onclick = async () => { toast('Actualizando cotizaciones…'); await loadQuotes(true); renderMacro(view); };
  view.querySelector('#mEdit').onclick = () => editMacro(() => renderMacro(view));
}

function editMacro(done) {
  const m = macroData();
  const reg = (k, r) => `
    <div class="c4 section-title" style="margin:10px 0 0">${esc(r.name)}</div>
    <label class="f">Tasa ${esc(r.bank)}<input data-r="${k}" data-f="rate" value="${esc(r.rate)}"></label>
    <label class="f c3" style="grid-column:span 3">Nota de la tasa<input data-r="${k}" data-f="rateNote" value="${esc(r.rateNote)}"></label>
    ${r.ind.map((row, i) => `<label class="f">${esc(row[0])}<input data-r="${k}" data-i="${i}" data-j="1" value="${esc(row[1])}"></label>
      <label class="f">Periodo / detalle<input data-r="${k}" data-i="${i}" data-j="2" value="${esc(row[2])}"></label>`).join('')}
    <label class="f c4">Lectura<textarea data-r="${k}" data-f="read" style="min-height:60px">${esc(r.read)}</textarea></label>`;
  const { el, close } = modal(`
    <div class="mh"><h2>Actualizar datos macro</h2><button class="btn ghost" data-close>✕</button></div>
    <div class="form">${reg('us', m.regions.us)}${reg('eu', m.regions.eu)}${reg('asia', m.regions.asia)}
      <label class="f c4">Mi lectura general (opcional)<textarea id="note">${esc(m.note)}</textarea></label></div>
    <div class="mfoot"><button class="btn" id="mReset">Restaurar</button><button class="btn" data-close>Cancelar</button><button class="btn primary" id="mSave">Guardar</button></div>`);
  el.querySelector('#mSave').onclick = () => {
    el.querySelectorAll('[data-r]').forEach(inp => {
      const r = m.regions[inp.dataset.r];
      if (inp.dataset.f) r[inp.dataset.f] = inp.value;
      else r.ind[+inp.dataset.i][+inp.dataset.j] = inp.value;
    });
    m.note = el.querySelector('#note').value;
    m.updated = new Date().toISOString().slice(0, 10);
    saveMacro(m); close(); toast('Datos guardados'); done();
  };
  el.querySelector('#mReset').onclick = () => { localStorage.removeItem('tradenote.macroGlobal'); close(); toast('Valores iniciales restaurados'); done(); };
}
