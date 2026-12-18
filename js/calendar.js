// Calendario económico estilo "Calendario completo".
import { api, store, settings, saveSettings, esc, fmtTime, fmtDate, dayKey, TZ_ET, TZ_CO, modal, toast, hasServer, staticData } from './util.js';
import { classify, tagOf, reactions, higherIsGood, CATS, FED_DECISIONS } from './events-kb.js';
import { nextMeetings, shortDate } from './macro.js';

const IMPACT_ES = { High: 'Alta', Medium: 'Media', Low: 'Baja', Holiday: 'Feriado' };
const IMPACT_CLS = { High: 'high', Medium: 'medium', Low: 'low', Holiday: 'holiday' };
const COLS = ['Acc.', 'Bonos', 'Divisa', 'Oro', 'M. prim.'];

let state = { events: [], fetched: null, actualsAuto: false, error: null, loading: null, sel: null };

const evKey = e => `${e.country}|${e.title}|${e.date}`;

export async function loadCalendar(force = false) {
  if (state.loading) return state.loading;
  const cached = store('calCache');
  if (!force && cached && Date.now() - cached.t < 10 * 60 * 1000) {
    Object.assign(state, cached.s);
    state.events.forEach(e => { e._d = new Date(e.date); });
    return state;
  }
  state.loading = (async () => {
    try {
      let a, b;
      if (await hasServer()) {
        [a, b] = await Promise.allSettled([api('/api/calendar?week=this'), api('/api/calendar?week=next')]);
      } else {
        a = await Promise.allSettled([staticData('calendar')]).then(r => r[0]);
        if (a.status === 'fulfilled' && !a.value.events?.length) a = { status: 'rejected', reason: new Error('El calendario publicado todavía está vacío.') };
        b = { status: 'rejected' };
      }
      if (a.status !== 'fulfilled') throw a.reason;
      const evs = [...a.value.events, ...(b.status === 'fulfilled' ? b.value.events : [])];
      const seen = new Set();
      state.events = evs.filter(e => { const k = evKey(e); if (seen.has(k)) return false; seen.add(k); return true; })
        .map(e => ({ ...e, _d: new Date(e.date) }))
        .sort((x, y) => x._d - y._d);
      state.fetched = a.value.fetched;
      state.actualsAuto = a.value.actuals_auto;
      state.error = a.value.stale ? 'Sin conexión: mostrando la última copia guardada.' : null;
      store('calCache', { t: Date.now(), s: { events: state.events, fetched: state.fetched, actualsAuto: state.actualsAuto, error: state.error } });
    } catch (err) {
      state.error = err.message || String(err);
      if (cached) Object.assign(state, cached.s, { error: state.error + ' Mostrando la última copia guardada.' });
    } finally {
      state.events.forEach(e => { if (!(e._d instanceof Date)) e._d = new Date(e.date); });
      state.loading = null;
    }
    return state;
  })();
  return state.loading;
}

// ---------------------------------------------------------------- análisis de valores
export function parseVal(s) {
  if (s === null || s === undefined) return null;
  const m = String(s).replace(',', '.').match(/-?\d+(\.\d+)?/);
  if (!m) return null;
  let n = parseFloat(m[0]);
  if (/K/i.test(s)) n *= 1e3;
  if (/M/.test(s)) n *= 1e6;
  if (/B/.test(s)) n *= 1e9;
  if (/T/.test(s)) n *= 1e12;
  return n;
}
const showVal = s => (s === undefined || s === null || s === '' ? '–' : esc(String(s).replace('.', ',')));

function actualOf(e) {
  const manual = (store('actuals') || {})[evKey(e)];
  return manual ?? (e.actual || '');
}

// sorpresa: 1 arriba, -1 abajo, 0 en línea, null sin dato
function surprise(e) {
  const a = parseVal(actualOf(e));
  if (a === null) return null;
  const ref = parseVal(e.forecast) ?? parseVal(e.previous);
  if (ref === null) return null;
  if (Math.abs(a - ref) < 1e-9) return 0;
  return a > ref ? 1 : -1;
}

// ---------------------------------------------------------------- textos
function listTitles(evs) {
  const t = evs.map(e => `<b>${esc(e.title)}</b>${e.country !== 'USD' ? ` <span class="muted">(${e.country})</span>` : ''}`);
  return t.length > 1 ? t.slice(0, -1).join(', ') + ' y ' + t.at(-1) : t[0];
}
function whenText(e) {
  return `${fmtDate(e._d, { weekday: 'long', day: 'numeric', month: 'long' }, TZ_ET)} a las ${fmtTime(e._d, TZ_ET)} ET (${fmtTime(e._d, TZ_CO)} en Colombia)`;
}
const allTime = e => /all day|tentative/i.test(e.time || '') || false;

export function summaryText(events = state.events, curFilter = settings().currencies) {
  const today = dayKey(new Date());
  const now = new Date();
  const mine = events.filter(e => curFilter.includes(e.country));
  const todays = mine.filter(e => dayKey(e._d) === today);
  const hi = todays.filter(e => e.impact === 'High');
  const md = todays.filter(e => e.impact === 'Medium');
  let s;
  if (hi.length) s = `Hoy salen <b>${hi.length} de alto impacto</b>: ${listTitles(hi)}.`;
  else if (md.length) s = `Hoy no hay datos de alto impacto; salen <b>${md.length} de impacto medio</b>: ${listTitles(md)}.`;
  else s = 'Hoy no hay datos de impacto alto ni medio en tus divisas.';
  const next = mine.find(e => e.impact === 'High' && e._d > now && dayKey(e._d) !== today);
  if (next) s += ` El próximo de alto impacto: <b>${esc(next.title)}</b>${next.country !== 'USD' ? ` (${next.country})` : ''}, ${whenText(next)}.`;
  return { html: s, hasHigh: hi.length > 0 };
}

function daysUntil(iso) {
  const today = new Date(dayKey(new Date()) + 'T00:00:00');
  return Math.round((new Date(iso + 'T00:00:00') - today) / 86400000);
}
export function nextFed() {
  return nextMeetings().find(x => x.name === 'Fed') || null;
}

// ---------------------------------------------------------------- render
function consBlock(e) {
  const { cat } = classify(e.title);
  const r = reactions(cat, e.country);
  if (!r) {
    return `<div class="cons"><div class="nodir">${e.impact === 'Holiday' ? 'Feriado: menos liquidez, spreads más amplios.' : 'Sin escenario de dirección: la reacción depende del tono y del contexto.'}</div></div>`;
  }
  const sp = surprise(e);
  const good = higherIsGood(cat);
  const tri = v => (v > 0 ? '<span class="tri u">▲</span>' : v < 0 ? '<span class="tri d">▼</span>' : '<span class="tri n">·</span>');
  const row = (dir, label) => {
    const hit = sp !== null && sp !== 0 ? (sp === dir ? 'hit' : 'miss') : '';
    return `<div class="crow ${hit}"><span>${dir > 0 ? '▲' : '▼'} <span class="lt">Sale </span>${label}</span>${r.map(v => tri(v * dir)).join('')}</div>`;
  };
  return `<div class="cons"><div class="ch"><span></span>${['Acc.', 'Bonos', 'Divisa', 'Oro', 'M.P.'].map(c => `<span>${c}</span>`).join('')}</div>${row(1, 'arriba')}${row(-1, 'abajo')}
    <div class="foot">${good ? '' : 'Dato más alto = peor para la economía. '}Divisa = ${e.country}</div></div>`;
}

function evRow(e) {
  const { cat, desc } = classify(e.title);
  const act = actualOf(e);
  const sp = surprise(e);
  const tag = tagOf(e.title);
  const hasFc = e.forecast !== undefined && e.forecast !== '';
  const done = !!act;
  const resCls = sp === null ? '' : sp > 0 ? 'up' : sp < 0 ? 'down' : '';
  const spWord = sp > 0 ? '▲ arriba de lo esperado' : sp < 0 ? '▼ debajo de lo esperado' : sp === 0 ? 'en línea con lo esperado' : '';
  const ref = hasFc ? 'predicción' : 'dato anterior';
  let pub = '';
  if (done && sp !== null) {
    const goodFor = sp === 0 ? '' : ((sp > 0) === higherIsGood(cat) ? ` Lectura positiva para el ${e.country}.` : ` Lectura negativa para el ${e.country}.`);
    pub = `<div class="pubnote"><span class="pill pub">PUBLICADO</span> Salió <b class="mono">${showVal(act)}</b> vs. ${ref} <b class="mono">${showVal(hasFc ? e.forecast : e.previous)}</b>: <b class="${sp > 0 ? 'up' : sp < 0 ? 'down' : ''}">${sp > 0 ? '▲ por encima de lo esperado' : sp < 0 ? '▼ por debajo de lo esperado' : 'en línea'}</b>.${goodFor} Se resalta el escenario típico asociado a la sorpresa; no es una reacción observada.</div>`;
  } else if (done) {
    pub = `<div class="pubnote"><span class="pill pub">PUBLICADO</span> Salió <b class="mono">${showVal(act)}</b>.</div>`;
  }
  const day = fmtDate(e._d, { weekday: 'short', day: 'numeric' }, TZ_CO).replace('.', '');
  const tm = allTime(e) ? esc(e.time || 'Todo el día') : `${fmtTime(e._d, TZ_ET)} ET · ${fmtTime(e._d, TZ_CO)} Col.`;
  return `
  <div class="ev i-${IMPACT_CLS[e.impact] || 'low'} ${done ? 'done' : ''}" data-key="${esc(evKey(e))}">
    <div class="when"><b>${esc(day.charAt(0).toUpperCase() + day.slice(1))}</b><div class="tm">${tm}</div><span class="cur">${esc(e.country)}</span></div>
    <div>
      <div class="title">${esc(e.title)} <span class="badge ${IMPACT_CLS[e.impact]}">${IMPACT_ES[e.impact] || e.impact}</span>
        <button class="qm" data-help="${esc(e.title)}" title="¿Qué es?">?</button>${tag ? `<span class="chip">${tag}</span>` : ''}</div>
      <div class="desc">${esc(desc)}</div>
      <div class="nums">
        <div class="nbox"><div class="k">Anterior</div><div class="v">${showVal(e.previous)}</div><div class="s">Último publicado</div></div>
        <span class="arr">→</span>
        <div class="nbox fc ${hasFc ? '' : 'none'}"><div class="k">Predicción</div><div class="v">${hasFc ? showVal(e.forecast) : '–'}</div><div class="s">${hasFc ? 'Consenso ForexFactory' : 'Sin predicción'}</div></div>
        <span class="arr">→</span>
        <div class="nbox res ${resCls}"><div class="k">Resultado</div>
          <div class="v act-v" title="Clic para escribir o corregir el resultado">${act ? showVal(act) : `<span class="dim">${e._d > new Date() ? 'pendiente' : '✎'}</span>`}</div>
          <input class="act-in hidden" value="${esc(act)}" placeholder="ej. 56.4" aria-label="Resultado">
          <div class="s">${spWord || (e._d > new Date() ? fmtDate(e._d, { hour: '2-digit', minute: '2-digit' }, TZ_CO) : 'Escríbelo si no carga')}</div></div>
      </div>
      ${pub}
    </div>
    ${consBlock(e)}
  </div>`;
}

export async function renderCalendar(view) {
  view.innerHTML = `<div class="page-head"><div><h1 class="page-title">Calendario económico</h1><p class="page-sub">Predicciones, resultados y qué suele pasar en cada mercado</p></div></div>
    <div class="card big" id="calCard"><div class="muted">Cargando calendario…</div></div>`;
  await loadCalendar();
  draw(view);
}

function draw(view) {
  const card = view.querySelector('#calCard');
  if (!card) return;
  const st = settings();
  const evs = state.events.filter(e => st.currencies.includes(e.country));
  const todayK = dayKey(new Date());

  // días de la semana (lun-vie de la semana seleccionada)
  const byDay = {};
  evs.forEach(e => { (byDay[dayKey(e._d)] ||= []).push(e); });
  const keys = Object.keys(byDay).sort();
  if (!state.sel || !byDay[state.sel]) state.sel = byDay[todayK] ? todayK : (keys.find(k => k >= todayK) || keys.at(-1));
  const anchor = state.sel ? new Date(state.sel + 'T12:00:00') : new Date();
  const monday = new Date(anchor); monday.setDate(anchor.getDate() - ((anchor.getDay() + 6) % 7));
  const week = [...Array(5)].map((_, i) => { const d = new Date(monday); d.setDate(monday.getDate() + i); return dayKey(d, Intl.DateTimeFormat().resolvedOptions().timeZone); });
  const hasPrev = keys.some(k => k < week[0]);
  const hasNext = keys.some(k => k > week[4]);

  const dayBox = k => {
    const list = byDay[k] || [];
    const order = { High: 0, Medium: 1, Low: 2, Holiday: 3 };
    const dots = list.filter(e => e.impact !== 'Low' || list.length < 14).sort((a, b) => order[a.impact] - order[b.impact])
      .map(e => `<i class="dot ${IMPACT_CLS[e.impact]}"></i>`).join('');
    const nh = list.filter(e => e.impact === 'High').length;
    const d = new Date(k + 'T12:00:00');
    const label = fmtDate(d, { weekday: 'short', day: 'numeric' }).replace('.', '');
    return `<div class="daybox ${k === state.sel ? 'sel' : ''} ${k < todayK ? 'past' : ''}" data-day="${k}">
      <div class="dn">${label.charAt(0).toUpperCase() + label.slice(1)}</div><div class="dots">${dots}</div>${nh ? `<div class="hc">${nh}</div>` : ''}</div>`;
  };

  const sum = summaryText(state.events, st.currencies);
  const fed = nextFed();
  const imp = st.impacts;
  const selEvents = (byDay[state.sel] || []).filter(e => imp.includes(e.impact));
  const selLabel = state.sel ? fmtDate(new Date(state.sel + 'T12:00:00'), { weekday: 'long', day: 'numeric', month: 'long' }) : '';
  const IMP_TXT = { High: 'impacto alto', Medium: 'impacto medio', Low: 'impacto bajo', Holiday: 'feriados' };
  const impLabel = imp.length === 4 ? 'todos los impactos' : imp.map(i => IMP_TXT[i]).join(' + ');
  const allCur = [...new Set(state.events.map(e => e.country))].sort();

  card.innerHTML = `
    ${state.error ? `<div class="notice warn" style="margin-bottom:16px">${esc(state.error)}</div>` : ''}
    <div class="cal-head">
      <div class="cal-summary">${sum.html}
        <div class="sub">${!state.actualsAuto && state.events.length ? 'Los resultados se cargan solos cuando ForexFactory lo permite; si no, escríbelos en la casilla “Resultado”.' : ''}</div>
      </div>
      <div>
        <div class="row" style="flex-wrap:nowrap">
          <button class="btn ghost sm wk-nav" id="wkPrev" ${hasPrev ? '' : 'disabled'} title="Semana anterior">‹</button>
          <div class="weekstrip">${week.map(dayBox).join('')}</div>
          <button class="btn ghost sm wk-nav" id="wkNext" ${hasNext ? '' : 'disabled'} title="Semana siguiente">›</button>
        </div>
        ${fed ? `<div class="countdown"><div class="n">${fed.days}</div><div class="t">días para la próxima decisión de la Fed (${shortDate(fed.date)})</div></div>` : ''}
        <div class="cb-row">${nextMeetings().filter(x => x.name !== 'Fed').map(x => `<div class="cb"><b>${x.days}</b> días · ${x.name} (${shortDate(x.date)})</div>`).join('')}</div>
      </div>
    </div>

    <div class="cal-meta">
      <div class="section-title" style="margin:0">${esc(selLabel)} · ${esc(impLabel)}</div>
      <div class="dim" style="font-size:14px">Predicciones actualizadas ${state.fetched ? fmtDate(new Date(state.fetched), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–'}
        <button class="btn ghost sm" id="calRefresh">↻</button></div>
    </div>
    <div class="cal-filters">
      ${['High', 'Medium', 'Low', 'Holiday'].map(i => `<button class="chip ${imp.includes(i) ? 'on' : ''}" data-imp="${i}"><i class="dot ${IMPACT_CLS[i]}"></i>${IMPACT_ES[i]}</button>`).join('')}
      <span class="dim" style="margin:0 6px">|</span>
      ${allCur.map(c => `<button class="chip ${st.currencies.includes(c) ? 'on' : ''}" data-cur="${c}">${c}</button>`).join('')}
    </div>

    <div class="ctable">
      <div class="thead"><span>Hora</span><span>Dato · anterior → predicción → resultado</span>
        <span class="cons-h"><span>Si sale</span>${COLS.map(c => `<span>${c}</span>`).join('')}</span></div>
      ${selEvents.length ? selEvents.map(evRow).join('') : `<div class="empty">No hay eventos con estos filtros este día.${!imp.includes('Low') ? ' Prueba activando “Baja”.' : ''}</div>`}
    </div>
    <p class="dim" style="font-size:12.5px;margin-top:14px">Flechas = escenario típico de manual cuando el dato sale arriba/abajo de la predicción. Bonos = precio (rendimiento en sentido contrario). Fuente de datos: feed público de ForexFactory. No es recomendación de inversión.</p>`;

  // eventos
  card.querySelectorAll('.daybox').forEach(b => b.onclick = () => { state.sel = b.dataset.day; draw(view); });
  card.querySelector('#wkPrev')?.addEventListener('click', () => { state.sel = [...keys].reverse().find(k => k < week[0]); draw(view); });
  card.querySelector('#wkNext')?.addEventListener('click', () => { state.sel = keys.find(k => k > week[4]); draw(view); });
  card.querySelector('#calRefresh').onclick = async () => { toast('Actualizando calendario…'); await loadCalendar(true); draw(view); };
  card.querySelectorAll('[data-imp]').forEach(b => b.onclick = () => {
    const i = b.dataset.imp; const s = new Set(settings().impacts);
    s.has(i) ? s.delete(i) : s.add(i); saveSettings({ impacts: [...s] }); draw(view);
  });
  card.querySelectorAll('[data-cur]').forEach(b => b.onclick = () => {
    const c = b.dataset.cur; const s = new Set(settings().currencies);
    s.has(c) ? s.delete(c) : s.add(c); saveSettings({ currencies: [...s] }); draw(view);
  });
  card.querySelectorAll('.act-v').forEach(v => v.onclick = () => {
    const inp = v.parentElement.querySelector('.act-in');
    v.classList.add('hidden'); inp.classList.remove('hidden'); inp.focus(); inp.select();
    inp.onblur = () => draw(view);
    inp.onkeydown = ev => { if (ev.key === 'Enter') inp.blur(); if (ev.key === 'Escape') { inp.onchange = null; draw(view); } };
  });
  card.querySelectorAll('.act-in').forEach(inp => inp.onchange = () => {
    const key = inp.closest('.ev').dataset.key;
    const m = store('actuals') || {};
    if (inp.value.trim()) m[key] = inp.value.trim(); else delete m[key];
    store('actuals', m); draw(view);
  });
  card.querySelectorAll('[data-help]').forEach(b => b.onclick = () => helpModal(b.dataset.help));
}

function helpModal(title) {
  const { cat, desc } = classify(title);
  const r = reactions(cat, 'USD');
  modal(`<div class="mh"><h2>${esc(title)}</h2><button class="btn ghost" data-close>✕</button></div>
    <p class="brief">${esc(desc)}</p>
    <p class="muted">Categoría: <b>${esc(CATS[cat].label)}</b></p>
    ${r ? `<p class="muted">Si sale por encima de lo esperado (evento de EE.UU.), el escenario típico es:
      ${COLS.map((c, i) => `${c} ${r[i] > 0 ? '<span class="up">▲</span>' : r[i] < 0 ? '<span class="down">▼</span>' : '·'}`).join(' · ')}.
      Si sale por debajo, al revés.</p>` : ''}
    <p class="dim" style="font-size:13px">El mercado reacciona a la <b>sorpresa</b> (resultado vs. predicción), no al número en sí. Con datos ya descontados o con varios datos a la vez, la reacción puede ser distinta.</p>`);
}

export const calendarState = () => state;
