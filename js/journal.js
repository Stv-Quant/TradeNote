// Diario de trading: operaciones, capturas, estadísticas.
import { db, uid, settings, esc, num, money, cls, modal, toast, lightbox, localInput, shrinkImage, fmtDate } from './util.js';
import { equityChart, dailyChart, barsHTML, moneyShort } from './charts.js';

const EMOTIONS = ['Tranquilo', 'Confiado', 'Ansioso', 'FOMO', 'Venganza', 'Miedo', 'Aburrido', 'Euforia'];
const MISTAKES = ['Sin plan', 'Entrada temprana', 'Entrada tarde', 'Moví el SL', 'Cerré antes', 'Sobreapalancado', 'Contra tendencia', 'Operé noticia', 'Sobreoperé'];
const SESSIONS = ['Asia', 'Londres', 'Nueva York', 'Solape LDN-NY'];

// ---------------------------------------------------------------- origen: bot o manual
export const isBot = t => t.origin === 'bot';
export function originBadge(t, short = false) {
  if (isBot(t)) return `<span class="chip bot" title="Abierta por un bot / Asesor Experto${t.magic ? ' · mágico ' + esc(t.magic) : ''}">🤖 Bot${!short && t.ea ? ' · ' + esc(t.ea.slice(0, 18)) : ''}</span>`;
  if (t.source === 'mt5' || t.origin === 'manual') return `<span class="chip manual" title="Abierta a mano">✋ Manual${!short && t.via && t.via !== 'EA' ? ' · ' + esc(t.via) : ''}</span>`;
  return '';
}
export const avClass = t => (isBot(t) ? 'av bot' : 'av');

export const loadTrades = async () => (await db.all('trades')).sort((a, b) => (b.date || '').localeCompare(a.date || ''));

export function netPnl(t) {
  const p = parseFloat(t.pnl);
  const f = parseFloat(t.fees) || 0;
  return isNaN(p) ? null : p - Math.abs(f) * (t.feesIncluded ? 0 : 1);
}
export function rMultiple(t) {
  const e = +t.entry, s = +t.sl, x = +t.exit;
  if (!e || !s || !x || e === s) return null;
  const risk = Math.abs(e - s);
  return ((x - e) / risk) * (t.side === 'sell' ? -1 : 1);
}
function plannedRR(t) {
  const e = +t.entry, s = +t.sl, tp = +t.tp;
  if (!e || !s || !tp || e === s) return null;
  return Math.abs(tp - e) / Math.abs(e - s);
}

export function stats(trades) {
  const closed = trades.filter(t => t.status !== 'open' && netPnl(t) !== null);
  const pn = closed.map(netPnl);
  const wins = pn.filter(p => p > 0), losses = pn.filter(p => p < 0);
  const gw = wins.reduce((a, b) => a + b, 0), gl = Math.abs(losses.reduce((a, b) => a + b, 0));
  const rs = closed.map(rMultiple).filter(r => r !== null);
  // racha y drawdown
  const chrono = [...closed].sort((a, b) => a.date.localeCompare(b.date));
  let eq = 0, peak = 0, dd = 0;
  const curve = [0];
  chrono.forEach(t => { eq += netPnl(t); curve.push(eq); peak = Math.max(peak, eq); dd = Math.min(dd, eq - peak); });
  return {
    n: closed.length, open: trades.filter(t => t.status === 'open').length,
    total: pn.reduce((a, b) => a + b, 0),
    winRate: closed.length ? (wins.length / closed.length) * 100 : null,
    pf: gl ? gw / gl : (gw ? Infinity : null),
    avgW: wins.length ? gw / wins.length : null, avgL: losses.length ? -gl / losses.length : null,
    avgR: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null,
    expectancy: closed.length ? pn.reduce((a, b) => a + b, 0) / closed.length : null,
    maxDD: dd, curve,
  };
}

// ---------------------------------------------------------------- vista
let filt = { month: new Date().toISOString().slice(0, 7), symbol: '', result: '', origin: '', q: '' };
let jTab = 'ops'; // ops | estudio
let chartMode = 'curva'; // curva | dias
let showFilters = false;
const urls = new Map(); // id imagen -> URL
async function imgURL(id) {
  if (urls.has(id)) return urls.get(id);
  const u = await db.imageURL(id);
  if (u) urls.set(id, u);
  return u;
}

export async function renderJournal(view) {
  const all = await loadTrades();
  const symbols = [...new Set(all.map(t => t.symbol).filter(Boolean))].sort();
  const months = [...new Set(all.map(t => (t.date || '').slice(0, 7)).filter(Boolean))].sort().reverse();
  if (!months.includes(filt.month) && filt.month) months.unshift(filt.month);

  const list = all.filter(t =>
    (!filt.month || (t.date || '').startsWith(filt.month)) &&
    (!filt.symbol || t.symbol === filt.symbol) &&
    (!filt.origin || (filt.origin === 'bot' ? isBot(t) : !isBot(t))) &&
    (!filt.result || (filt.result === 'win' ? netPnl(t) > 0 : filt.result === 'loss' ? netPnl(t) < 0 : t.status === 'open')) &&
    (!filt.q || JSON.stringify([t.notes, t.setup, t.tags, t.symbol]).toLowerCase().includes(filt.q.toLowerCase())));
  const s = stats(list);

  view.innerHTML = `
    <div class="page-head"><div><h1 class="page-title">Diario</h1><p class="page-sub">Cada operación con su captura, su plan y su lección</p></div><span class="spacer"></span>
      <div class="seg jtabs" id="jTabs"><button type="button" data-v="ops" class="${jTab === 'ops' ? 'on' : ''}">Operaciones</button><button type="button" data-v="estudio" class="${jTab === 'estudio' ? 'on' : ''}">📊 Estudio</button></div>
      <button class="btn primary d-only" id="jNew"><svg class="ic"><use href="#i-plus"/></svg>Operación</button></div>
    <div class="monthnav">
      <button type="button" class="btn ghost sm" id="mPrev" aria-label="Mes anterior">‹</button>
      <b>${filt.month ? monthName(filt.month) : 'Todos los meses'}</b>
      <button type="button" class="btn ghost sm" id="mNext" aria-label="Mes siguiente" ${filt.month && filt.month >= new Date().toISOString().slice(0, 7) ? 'disabled' : ''}>›</button>
      <button type="button" class="chip ${filt.month ? '' : 'on'}" id="mAll">Todo</button>
      <span class="spacer"></span>
      <button type="button" class="btn ghost sm" id="fToggle">⚙︎ Filtros${filt.symbol || filt.result || filt.origin || filt.q ? ' •' : ''}</button>
    </div>
    <div class="filters ${filt.symbol || filt.result || filt.origin || filt.q || showFilters ? '' : 'hide'}" id="fBox" style="margin-bottom:14px">
      <select id="fSym"><option value="">Todos los activos</option>${symbols.map(x => `<option ${x === filt.symbol ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
      <select id="fRes">
        <option value="">Ganadoras y perdedoras</option><option value="win" ${filt.result === 'win' ? 'selected' : ''}>Solo ganadoras</option>
        <option value="loss" ${filt.result === 'loss' ? 'selected' : ''}>Solo perdedoras</option><option value="open" ${filt.result === 'open' ? 'selected' : ''}>Abiertas</option></select>
      <select id="fOri"><option value="">Bot y manual</option><option value="bot" ${filt.origin === 'bot' ? 'selected' : ''}>🤖 Solo bot</option><option value="manual" ${filt.origin === 'manual' ? 'selected' : ''}>✋ Solo manual</option></select>
      <input id="fQ" placeholder="Buscar en notas…" value="${esc(filt.q)}" style="width:190px">
    </div>

    <div class="grid kpi4">
      ${stat('Resultado', money(s.total), `${s.n} cerradas${s.open ? ` · ${s.open} abiertas` : ''}`, cls(s.total))}
      ${stat('Aciertos', s.winRate === null ? '–' : num(s.winRate, 0) + '%', s.n ? `${Math.round((s.winRate / 100) * s.n)} ganadas de ${s.n}` : 'Sin operaciones cerradas')}
      ${stat('Profit factor', s.pf === null ? '–' : s.pf === Infinity ? '∞' : num(s.pf), s.pf === null || s.pf === Infinity ? 'Ganado ÷ perdido' : `Ganas ${money(s.pf).replace('+', '')} por cada $1 perdido`, s.pf === null ? '' : s.pf >= 1 ? 'up' : 'down')}
      ${stat('Peor caída', money(s.maxDD), 'Mayor bajada desde un máximo', s.maxDD < 0 ? 'down' : '')}
    </div>
    <div id="jBody"></div>`;
  const jb = view.querySelector('#jBody');
  if (jTab === 'estudio') { jb.innerHTML = studyHTML(list); }
  else {
    jb.innerHTML = `${botVsManual(list)}
    <div class="grid eqgrid" style="margin-top:14px">
      <div class="card"><div class="row" style="margin-bottom:8px"><div class="seg mini" id="cMode"><button type="button" data-v="curva" class="${chartMode === 'curva' ? 'on' : ''}">Acumulado</button><button type="button" data-v="dias" class="${chartMode === 'dias' ? 'on' : ''}">Por día</button></div><span class="spacer"></span>
        <span class="dim" style="font-size:12.5px">${s.n} operaciones · <b class="${cls(s.total)}">${money(s.total)}</b></span></div><div id="eqChart"></div></div>
      <div class="card"><div class="section-title">${filt.month ? monthName(filt.month) : 'Mes actual'} por día</div><div id="heat"></div></div>
    </div>

    <div class="row" style="margin:22px 0 10px"><div class="section-title" style="margin:0">Operaciones (${list.length})</div><span class="spacer"></span><span class="dim mouse-only" style="font-size:12.5px">📷 Arrastra una captura sobre una operación para agregarla</span></div>
    <div class="trades" id="tList">${list.length ? '' : `<div class="empty card">Aún no hay operaciones aquí. Pulsa <b>+</b> para registrar una.</div>`}</div>`;

    const drawChart = () => chartMode === 'dias' ? dailyChart(view.querySelector('#eqChart'), dayPoints(list)) : equityChart(view.querySelector('#eqChart'), curvePoints(list));
    drawChart();
    view.querySelectorAll('#cMode button').forEach(b => b.onclick = () => { chartMode = b.dataset.v; view.querySelectorAll('#cMode button').forEach(x => x.classList.toggle('on', x === b)); drawChart(); });
    view.querySelector('#heat').innerHTML = heatmap(all, filt.month || new Date().toISOString().slice(0, 7));

    const tl = view.querySelector('#tList');
    for (const t of list) {
      const p = netPnl(t), r = rMultiple(t);
      const el = document.createElement('div');
      el.className = `trade ${t.status === 'open' ? '' : p > 0 ? 'win' : p < 0 ? 'loss' : ''}${isBot(t) ? ' is-bot' : ''}`;
      el.innerHTML = `<div class="${avClass(t)}">${isBot(t) ? '🤖' : esc((t.symbol || '?').slice(0, 3))}</div>
        <div><div class="t1"><span class="sym">${esc(t.symbol || '—')}</span><span class="side ${t.side}">${t.side === 'sell' ? 'VENTA' : 'COMPRA'}</span>
          ${t.status === 'open' ? '<span class="chip">abierta</span>' : ''}${t.setup ? `<span class="chip">${esc(t.setup)}</span>` : ''}
          ${originBadge(t)}${(t.tags || []).map(x => `<span class="chip">#${esc(x)}</span>`).join('')}</div>
          <div class="t2">${t.date ? fmtDate(new Date(t.date), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}
            ${t.size ? ` · ${esc(t.size)} lotes` : ''}${t.entry ? ` · ${esc(t.entry)} → ${esc(t.exit || '…')}` : ''}${t.emotion ? ` · ${esc(t.emotion)}` : ''}
            ${t.notes ? ` · <span class="dim">${esc(t.notes.slice(0, 90))}${t.notes.length > 90 ? '…' : ''}</span>` : ''}</div>
          <div class="thumbs"></div></div>
        <div class="pnl ${cls(p)}">${p === null ? (t.status === 'open' ? '<span class="chip">abierta</span>' : '–') : money(p)}<small>${r === null ? '' : num(r) + 'R'}</small></div>
        <button type="button" class="shotbtn ${(t.images || []).length ? '' : 'need'}" title="Agregar captura">📷${(t.images || []).length ? '' : '<span>+</span>'}</button>`;
      el.onclick = e => { if (e.target.closest('.shotbtn,.thumbs img')) return; openTrade(t.id, () => renderJournal(view)); };
      el.querySelector('.shotbtn').onclick = () => pickShots(t, () => renderJournal(view));
      el.ondragover = e => { if ([...(e.dataTransfer?.items || [])].some(i => i.kind === 'file')) { e.preventDefault(); el.classList.add('over'); } };
      el.ondragleave = () => el.classList.remove('over');
      el.ondrop = e => { e.preventDefault(); el.classList.remove('over'); addShots(t, [...e.dataTransfer.files], () => renderJournal(view)); };
      tl.appendChild(el);
      const th = el.querySelector('.thumbs');
      for (const id of (t.images || []).slice(0, 4)) {
        const u = await imgURL(id);
        if (u) { const im = document.createElement('img'); im.src = u; im.alt = ''; im.onclick = () => lightbox(u); th.appendChild(im); }
      }
    }
  }

  const re = () => renderJournal(view);
  const shiftMonth = k => { const [y, m] = (filt.month || new Date().toISOString().slice(0, 7)).split('-').map(Number); const d = new Date(y, m - 1 + k, 15); filt.month = d.toISOString().slice(0, 7); re(); };
  view.querySelector('#mPrev').onclick = () => shiftMonth(-1);
  view.querySelector('#mNext').onclick = () => shiftMonth(1);
  view.querySelector('#mAll').onclick = () => { filt.month = filt.month ? '' : new Date().toISOString().slice(0, 7); re(); };
  view.querySelector('#fToggle').onclick = () => { showFilters = !showFilters; view.querySelector('#fBox').classList.toggle('hide', !showFilters); };
  view.querySelector('#fSym').onchange = e => { filt.symbol = e.target.value; re(); };
  view.querySelector('#fRes').onchange = e => { filt.result = e.target.value; re(); };
  view.querySelector('#fOri').onchange = e => { filt.origin = e.target.value; re(); };
  view.querySelector('#fQ').onchange = e => { filt.q = e.target.value; re(); };
  view.querySelector('#jNew').onclick = () => openTrade(null, re);
  view.querySelectorAll('#jTabs button').forEach(b => b.onclick = () => { jTab = b.dataset.v; re(); });
}

// puntos de la curva en orden cronológico
export function curvePoints(list) {
  const closed = list.filter(t => t.status !== 'open' && netPnl(t) !== null && t.date).sort((a, b) => a.date.localeCompare(b.date));
  let acc = 0;
  return closed.map(t => { const p = netPnl(t); acc += p; return { v: +acc.toFixed(2), p, t: new Date(t.date), label: `${t.symbol || '—'} ${t.side === 'sell' ? 'venta' : 'compra'}${isBot(t) ? ' 🤖' : ''}` }; });
}

export function dayPoints(list) {
  const by = new Map();
  for (const t of list) {
    if (t.status === 'open' || netPnl(t) === null || !t.date) continue;
    const d = t.date.slice(0, 10), x = by.get(d) || { d, v: 0, n: 0 };
    x.v += netPnl(t); x.n++; by.set(d, x);
  }
  return [...by.values()].sort((a, b) => a.d.localeCompare(b.d)).map(x => ({ ...x, v: +x.v.toFixed(2) }));
}

// ---------------------------------------------------------------- capturas rápidas (sin abrir el formulario)
function pickShots(t, done) {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = true;
  inp.onchange = () => addShots(t, [...inp.files], done);
  inp.click();
}
async function addShots(t, files, done) {
  files = files.filter(f => f.type.startsWith('image/'));
  if (!files.length) return;
  toast('Guardando captura…');
  try {
    const ids = [];
    for (const f of files) {
      const id = uid();
      await db.put('images', { id, tradeId: t.id, blob: await shrinkImage(f), created: new Date().toISOString() });
      ids.push(id);
    }
    const cur = (await db.get('trades', t.id)) || t;
    await db.put('trades', { ...cur, images: [...(cur.images || []), ...ids], updated: new Date().toISOString() });
    toast(ids.length > 1 ? `${ids.length} capturas agregadas` : 'Captura agregada');
    done && done();
  } catch (e) { toast('No se pudo guardar: ' + e.message, 4000); }
}

// ---------------------------------------------------------------- estudio de las operaciones
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
function group(list, keyFn, { order, min = 1 } = {}) {
  const g = new Map();
  for (const t of list) {
    const keys = [].concat(keyFn(t)).filter(k => k !== undefined && k !== null && k !== '');
    for (const k of keys) {
      const x = g.get(k) || { label: k, v: 0, n: 0, w: 0 };
      const p = netPnl(t); x.v += p; x.n++; if (p > 0) x.w++;
      g.set(k, x);
    }
  }
  let rows = [...g.values()].filter(r => r.n >= min).map(r => ({ ...r, v: +r.v.toFixed(2), win: (r.w / r.n) * 100 }));
  if (order) rows.sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label));
  else rows.sort((a, b) => b.v - a.v);
  return rows;
}
function streaks(closed) {
  let w = 0, l = 0, bw = 0, bl = 0;
  for (const t of closed) { const p = netPnl(t); if (p > 0) { w++; l = 0; bw = Math.max(bw, w); } else if (p < 0) { l++; w = 0; bl = Math.max(bl, l); } }
  return { bw, bl };
}
function studyHTML(list) {
  const closed = list.filter(t => t.status !== 'open' && netPnl(t) !== null && t.date).sort((a, b) => a.date.localeCompare(b.date));
  if (closed.length < 3) return `<div class="card big" style="margin-top:14px"><div class="empty">Necesito al menos 3 operaciones cerradas en este filtro para estudiarlas.</div></div>`;
  const s = stats(closed);
  const hourOf = t => new Date(t.date).getHours();
  const byDay = group(closed, t => DIAS[new Date(t.date).getDay()], { order: DIAS.slice(1).concat(DIAS[0]) });
  const byHour = group(closed, t => String(hourOf(t)).padStart(2, '0') + ':00', { order: Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0') + ':00') });
  const bySym = group(closed, t => t.symbol || '—').slice(0, 8);
  const bySide = group(closed, t => (t.side === 'sell' ? 'Ventas' : 'Compras'));
  const byOrigin = group(closed, t => (isBot(t) ? '🤖 Bot' : '✋ Manual'));
  const bySetup = group(closed, t => t.setup);
  const byEmo = group(closed, t => t.emotion);
  const byMis = group(closed, t => t.mistakes || []).sort((a, b) => a.v - b.v);
  const durMin = closed.filter(t => t.closeDate).map(t => (new Date(t.closeDate) - new Date(t.date)) / 60000).filter(x => x >= 0 && x < 60 * 24 * 60);

  // conclusiones automáticas
  const ins = [];
  const big = arr => arr.filter(r => r.n >= 2);
  const best = rows => big(rows).sort((a, b) => b.v - a.v)[0], worst = rows => big(rows).sort((a, b) => a.v - b.v)[0];
  const bd = best(byDay), wd = worst(byDay);
  if (bd && bd.v > 0) ins.push(['up', `Tu mejor día es el <b>${bd.label.toLowerCase()}</b>: ${money(bd.v)} en ${bd.n} operaciones (${num(bd.win, 0)}% ganadoras).`]);
  if (wd && wd.v < 0 && wd !== bd) ins.push(['down', `Los <b>${wd.label.toLowerCase()}</b> te cuestan ${money(wd.v)}. Revisa si operas peor ese día o redúcelo.`]);
  const bs = best(bySym), ws = worst(bySym.length ? group(closed, t => t.symbol || '—') : []);
  if (bs && bs.v > 0) ins.push(['up', `Donde más ganas: <b>${esc(bs.label)}</b> (${money(bs.v)}, ${num(bs.win, 0)}% ganadoras).`]);
  if (ws && ws.v < 0) ins.push(['down', `Donde más pierdes: <b>${esc(ws.label)}</b> (${money(ws.v)} en ${ws.n} operaciones).`]);
  const bh = best(byHour), wh = worst(byHour);
  if (bh && bh.v > 0) ins.push(['up', `Tu mejor hora para entrar: <b>${bh.label}</b> (${money(bh.v)}).`]);
  if (wh && wh.v < 0) ins.push(['down', `Entrar a las <b>${wh.label}</b> te ha restado ${money(wh.v)}.`]);
  if (s.avgW && s.avgL) {
    const ratio = s.avgW / Math.abs(s.avgL);
    const need = 100 / (1 + ratio);
    ins.push([ratio >= 1 ? 'up' : 'warn', `Ganas ${money(s.avgW)} en promedio y pierdes ${money(s.avgL)}: ratio <b>1:${num(ratio, 2)}</b>. Con eso necesitas más de <b>${num(need, 0)}%</b> de acierto para ganar; tienes ${num(s.winRate, 0)}%.`]);
  }
  // después de una pérdida
  let afterL = 0, afterLW = 0;
  for (let i = 1; i < closed.length; i++) if (netPnl(closed[i - 1]) < 0) { afterL++; if (netPnl(closed[i]) > 0) afterLW++; }
  if (afterL >= 3) {
    const r = (afterLW / afterL) * 100;
    if (r < s.winRate - 8) ins.push(['warn', `Después de perder aciertas solo el <b>${num(r, 0)}%</b> (normalmente ${num(s.winRate, 0)}%). Ojo con el trading de venganza: haz una pausa tras una pérdida.`]);
    else ins.push(['up', `Después de una pérdida mantienes la calma: aciertas ${num(r, 0)}% en la siguiente.`]);
  }
  const sd = bySide.length === 2 ? bySide : null;
  if (sd && Math.abs(sd[0].v - sd[1].v) > Math.abs(s.total) * 0.3) ins.push(['', `Te va mejor en <b>${sd[0].label.toLowerCase()}</b> (${money(sd[0].v)}) que en ${sd[1].label.toLowerCase()} (${money(sd[1].v)}).`]);
  if (byMis[0] && byMis[0].v < 0) ins.push(['down', `El error que más te cuesta: <b>${esc(byMis[0].label)}</b> (${money(byMis[0].v)} en ${byMis[0].n} operaciones).`]);
  const st = streaks(closed);
  ins.push(['', `Racha máxima: <b>${st.bw}</b> ganadoras seguidas y <b>${st.bl}</b> perdedoras seguidas.`]);
  const withShot = closed.filter(t => (t.images || []).length).length;
  if (withShot / closed.length < 0.5) ins.push(['warn', `Solo ${withShot} de ${closed.length} operaciones tienen captura. Toca 📷 en cada una: revisar el gráfico es donde más se aprende.`]);

  const card = (title, html, sub = '') => `<div class="card study"><div class="row" style="margin-bottom:12px"><div class="section-title" style="margin:0">${title}</div><span class="spacer"></span><span class="dim" style="font-size:11.5px">${sub}</span></div>${html}</div>`;
  const dist = (() => {
    const pn = closed.map(netPnl);
    const lo = Math.min(...pn), hi = Math.max(...pn);
    const nb = Math.min(12, Math.max(5, Math.round(Math.sqrt(pn.length)) + 2));
    const w = (hi - lo) / nb || 1;
    const bins = Array.from({ length: nb }, (_, i) => ({ a: lo + i * w, n: 0 }));
    pn.forEach(p => bins[Math.min(nb - 1, Math.floor((p - lo) / w))].n++);
    const mx = Math.max(...bins.map(b => b.n));
    return `<div class="hist">${bins.map(b => `<div class="hb" title="${moneyShort(b.a)} a ${moneyShort(b.a + w)}: ${b.n} operaciones"><i class="${b.a + w / 2 >= 0 ? 'up' : 'down'}" style="height:${(b.n / mx) * 100}%"></i></div>`).join('')}</div>
      <div class="hist-ax"><span>${moneyShort(lo)}</span><span>0</span><span>${moneyShort(hi)}</span></div>`;
  })();
  const avgDur = durMin.length ? durMin.reduce((a, b) => a + b, 0) / durMin.length : null;
  const fmtDur = m => (m < 60 ? `${Math.round(m)} min` : m < 1440 ? `${num(m / 60, 1)} h` : `${num(m / 1440, 1)} días`);

  return `
    <div class="card big insights" style="margin-top:14px">
      <div class="section-title">Lo que dicen tus ${closed.length} operaciones</div>
      <ul>${ins.map(([c, t]) => `<li class="${c}">${t}</li>`).join('')}</ul>
      <div class="kpis">
        <div><span>Ganancia media</span><b class="up">${s.avgW ? money(s.avgW) : '–'}</b></div>
        <div><span>Pérdida media</span><b class="down">${s.avgL ? money(s.avgL) : '–'}</b></div>
        <div><span>Duración media</span><b>${avgDur === null ? '–' : fmtDur(avgDur)}</b></div>
        <div><span>Mejor operación</span><b class="up">${money(Math.max(...closed.map(netPnl)))}</b></div>
        <div><span>Peor operación</span><b class="down">${money(Math.min(...closed.map(netPnl)))}</b></div>
        <div><span>Promedio por operación</span><b class="${cls(s.expectancy)}">${money(s.expectancy)}</b></div>
      </div>
    </div>
    <div class="grid g2 studygrid" style="margin-top:14px">
      ${card('Por día de la semana', barsHTML(byDay), 'P&L · ops · % ganadoras')}
      ${card('Por hora de entrada', barsHTML(byHour), 'tu hora local')}
      ${card('Por activo', barsHTML(bySym), 'los 8 principales')}
      ${card('Distribución de resultados', dist, 'cuántas operaciones en cada rango')}
      ${card('Compras vs. ventas', barsHTML(bySide))}
      ${byOrigin.length > 1 ? card('Bot vs. manual', barsHTML(byOrigin)) : ''}
      ${card('Por setup', barsHTML(bySetup, { empty: 'Anota el setup en tus operaciones (Más detalles) para ver cuál funciona.' }))}
      ${card('Por emoción', barsHTML(byEmo, { empty: 'Marca cómo te sentías en cada operación para ver cuánto te cuesta.' }))}
      ${card('Errores y su costo', barsHTML(byMis, { empty: 'Marca tus errores en cada operación y aquí verás cuánto te cuesta cada uno.' }))}
    </div>`;
}

function botVsManual(list) {
  const b = list.filter(isBot), m = list.filter(t => !isBot(t));
  if (!b.length) return '';
  const col = (title, cl, arr) => { const x = stats(arr); return `<div class="bvm ${cl}"><div class="k">${title}</div><div class="v ${cls(x.total)}">${money(x.total)}</div>
    <div class="s">${x.n} cerradas · win ${x.winRate === null ? '–' : num(x.winRate, 0) + '%'} · PF ${x.pf === null ? '–' : x.pf === Infinity ? '∞' : num(x.pf)}</div></div>`; };
  return `<div class="card bvm-card" style="margin-top:14px"><div class="section-title">Bot vs. manual</div><div class="bvm-row">${col('🤖 Bot', 'bot', b)}${col('✋ Manual', 'manual', m)}</div></div>`;
}

const stat = (k, v, s, c = '') => `<div class="stat"><div class="k">${esc(k)}</div><div class="v ${c}">${esc(v)}</div><div class="s">${esc(s)}</div></div>`;
const monthName = m => { const d = new Date(m + '-15T12:00:00'); const s = fmtDate(d, { month: 'long', year: 'numeric' }); return s.charAt(0).toUpperCase() + s.slice(1); };

function heatmap(trades, month) {
  const [y, mo] = month.split('-').map(Number);
  const first = new Date(y, mo - 1, 1);
  const days = new Date(y, mo, 0).getDate();
  const byDay = {};
  trades.filter(t => t.status !== 'open' && (t.date || '').startsWith(month)).forEach(t => {
    const d = +t.date.slice(8, 10);
    byDay[d] = byDay[d] || { p: 0, n: 0 };
    byDay[d].p += netPnl(t) || 0; byDay[d].n++;
  });
  const lead = (first.getDay() + 6) % 7;
  let h = '<div class="heat">' + ['L', 'M', 'X', 'J', 'V', 'S', 'D'].map(d => `<div class="hd">${d}</div>`).join('');
  for (let i = 0; i < lead; i++) h += '<div class="hc blank"></div>';
  for (let d = 1; d <= days; d++) {
    const x = byDay[d];
    const isToday = month === new Date().toISOString().slice(0, 7) && d === new Date().getDate();
    h += `<div class="hc ${x ? (x.p > 0 ? 'pos' : x.p < 0 ? 'neg' : '') : ''} ${isToday ? 'today' : ''}" title="${x ? x.n + ' operaciones' : ''}"><span class="d">${d}</span>${x ? `<span class="p ${cls(x.p)}">${Math.abs(x.p) >= 1000 ? (x.p / 1000).toFixed(1) + 'k' : Math.round(x.p)}</span>` : ''}</div>`;
  }
  return h + '</div>';
}

// ---------------------------------------------------------------- formulario
export async function openTrade(id, onDone, preset = {}) {
  const st = settings();
  const t = id ? await db.get('trades', id) : {
    id: uid(), date: localInput(), symbol: '', side: 'buy', status: 'closed', images: [], tags: [], mistakes: [], rating: 0, source: 'manual', ...preset,
  };
  const pending = []; // imágenes nuevas sin guardar {id, blob}
  const removed = [];
  const imgs = [...(t.images || [])];

  const opt = (arr, v) => `<option value=""></option>` + arr.map(x => `<option ${x === v ? 'selected' : ''}>${esc(x)}</option>`).join('');
  const recent = [...new Set((await db.all('trades')).sort((a, b) => (b.date || '').localeCompare(a.date || '')).map(x => x.symbol).filter(Boolean))];
  const symChips = [...new Set([...recent, 'XAUUSD', 'EURUSD', 'US30', 'NAS100', 'GBPUSD', 'BTCUSD'])].slice(0, 7);
  const pv = parseFloat(t.pnl);
  const res = t.status === 'open' ? 'open' : !isNaN(pv) && pv < 0 ? 'loss' : 'win';
  const hasDetails = !!(t.entry || t.sl || t.setup || t.emotion || (t.mistakes || []).length);
  const { el, close } = modal(`
    <div class="mh"><h2>${id ? 'Editar operación' : 'Nueva operación'}</h2>
      ${id ? '<button class="btn danger sm" id="tDel">Eliminar</button>' : ''}<button class="btn ghost" data-close>✕</button></div>
    <div class="qform">
      <div class="q">
        <div class="ql">¿Qué operaste?</div>
        <input id="symbol" class="qsym" list="symList" placeholder="XAUUSD" value="${esc(t.symbol)}" autocomplete="off" autocapitalize="characters">
        <div class="row qchips" id="symChips">${symChips.map(x => `<button type="button" class="chip ${x === t.symbol ? 'on' : ''}" data-s="${esc(x)}">${esc(x)}</button>`).join('')}</div>
      </div>
      <div class="q qrow">
        <div class="seg big" id="side"><button type="button" data-v="buy" class="buy ${t.side !== 'sell' ? 'on' : ''}">▲ Compra</button><button type="button" data-v="sell" class="sell ${t.side === 'sell' ? 'on' : ''}">▼ Venta</button></div>
        <div class="seg big" id="origin"><button type="button" data-v="manual" class="${t.origin !== 'bot' ? 'on' : ''}">✋ Yo</button><button type="button" data-v="bot" class="bot ${t.origin === 'bot' ? 'on' : ''}">🤖 Bot</button></div>
      </div>
      <div class="q">
        <div class="ql">¿Cómo te fue?</div>
        <div class="seg big res" id="res"><button type="button" data-v="win" class="buy ${res === 'win' ? 'on' : ''}">Gané</button><button type="button" data-v="loss" class="sell ${res === 'loss' ? 'on' : ''}">Perdí</button><button type="button" data-v="open" class="${res === 'open' ? 'on' : ''}">Abierta</button></div>
        <div class="qamt" id="amtBox"><span class="cur" id="amtSign">${res === 'loss' ? '−' : '+'}${st.currency === 'USD' ? '$' : ''}</span><input id="amt" type="text" inputmode="decimal" placeholder="0" value="${isNaN(pv) ? '' : esc(String(Math.abs(pv)).replace('.', ','))}"><span class="dim">${esc(st.currency)}</span></div>
      </div>
      <div class="q">
        <div class="drop" id="drop"><span class="mouse-only">📷 <b>Captura del gráfico</b> · arrástrala, pégala con <b>Ctrl+V</b> o <u>haz clic</u></span><span class="touch-only">📷 <b>Agregar captura</b> del gráfico (galería o cámara)</span>
          <input type="file" id="file" accept="image/*" multiple hidden></div>
        <div class="shots" id="shots"></div>
      </div>
      <div class="q"><textarea id="notes" rows="3" placeholder="¿Por qué entraste? ¿Qué aprendiste?">${esc(t.notes || '')}</textarea></div>
      <div class="q qdate"><span>📅</span><input type="datetime-local" id="date" value="${esc(t.date)}"></div>

      <details class="more" ${hasDetails ? 'open' : ''}><summary>Más detalles <span class="dim">· precios, setup, emoción, errores</span></summary>
        <div class="form">
          <label class="f">Entrada<input id="entry" type="number" step="any" inputmode="decimal" value="${esc(t.entry ?? '')}"></label>
          <label class="f">Stop loss<input id="sl" type="number" step="any" inputmode="decimal" value="${esc(t.sl ?? '')}"></label>
          <label class="f">Take profit<input id="tp" type="number" step="any" inputmode="decimal" value="${esc(t.tp ?? '')}"></label>
          <label class="f">Salida<input id="exit" type="number" step="any" inputmode="decimal" value="${esc(t.exit ?? '')}"></label>
          <label class="f">Lotes<input id="size" type="number" step="any" inputmode="decimal" value="${esc(t.size ?? '')}"></label>
          <label class="f">Comisiones / swap<input id="fees" type="number" step="any" inputmode="decimal" value="${esc(t.fees ?? '')}"></label>
          <div class="f c2">R de la operación<div class="mono" id="rOut" style="padding:9px 0;font-weight:700">–</div></div>
          <label class="f">Setup<input id="setup" list="setupList" value="${esc(t.setup || '')}"></label>
          <label class="f">Temporalidad<select id="timeframe">${opt(['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1'], t.timeframe)}</select></label>
          <label class="f">Sesión<select id="session">${opt(SESSIONS, t.session)}</select></label>
          <label class="f">Emoción<select id="emotion">${opt(EMOTIONS, t.emotion)}</select></label>
          <div class="f c4">Errores<div class="row" id="mistakes" style="gap:6px">${MISTAKES.map(m => `<button type="button" class="chip ${(t.mistakes || []).includes(m) ? 'on' : ''}" data-m="${esc(m)}">${esc(m)}</button>`).join('')}</div></div>
          <div class="f c2">Calidad de ejecución<div class="stars" id="rating">${[1, 2, 3, 4, 5].map(i => `<button type="button" data-r="${i}" class="${i <= (t.rating || 0) ? 'on' : ''}">★</button>`).join('')}</div></div>
          <label class="f c2">Etiquetas<input id="tags" placeholder="noticia, A+, …" value="${esc((t.tags || []).join(', '))}"></label>
        </div>
      </details>
    </div>
    <datalist id="symList">${['XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'USDCOP', 'US30', 'NAS100', 'SPX500', 'BTCUSD', 'USOIL', 'GBPJPY', 'AUDUSD', 'USDCAD'].map(x => `<option>${x}</option>`).join('')}</datalist>
    <datalist id="setupList">${st.setups.map(x => `<option>${esc(x)}</option>`).join('')}</datalist>
    <div class="mfoot"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="tSave">Guardar</button></div>`,
  { onClose: () => document.removeEventListener('paste', onPaste) });

  const $ = s => el.querySelector(s);
  const segVal = s => $(s + ' .on')?.dataset.v;
  el.querySelectorAll('.seg').forEach(sg => sg.querySelectorAll('button').forEach(b => b.onclick = () => { sg.querySelectorAll('button').forEach(x => x.classList.remove('on')); b.classList.add('on'); calcR(); }));
  el.querySelectorAll('#mistakes .chip').forEach(b => b.onclick = () => b.classList.toggle('on'));
  el.querySelectorAll('#symChips .chip').forEach(b => b.onclick = () => { $('#symbol').value = b.dataset.s; el.querySelectorAll('#symChips .chip').forEach(x => x.classList.toggle('on', x === b)); });
  const syncRes = () => {
    const r = segVal('#res');
    $('#amtBox').classList.toggle('hide', r === 'open');
    $('#amtBox').classList.toggle('loss', r === 'loss');
    $('#amtSign').textContent = (r === 'loss' ? '−' : '+') + (st.currency === 'USD' ? '$' : '');
  };
  el.querySelectorAll('#res button').forEach(b => b.addEventListener('click', syncRes));
  $('#amt').addEventListener('input', () => {
    const v = $('#amt').value;
    if (v.trim().startsWith('-')) { $('#amt').value = v.replace('-', ''); el.querySelectorAll('#res button').forEach(x => x.classList.toggle('on', x.dataset.v === 'loss')); syncRes(); }
  });
  syncRes();
  if (!id) setTimeout(() => { if (!matchMedia('(hover: none)').matches) $('#symbol').focus(); }, 60);
  el.querySelectorAll('#rating button').forEach(b => b.onclick = () => el.querySelectorAll('#rating button').forEach(x => x.classList.toggle('on', +x.dataset.r <= +b.dataset.r)));
  const calcR = () => {
    const r = rMultiple({ entry: $('#entry').value, sl: $('#sl').value, exit: $('#exit').value, side: segVal('#side') });
    const rr = plannedRR({ entry: $('#entry').value, sl: $('#sl').value, tp: $('#tp').value });
    $('#rOut').innerHTML = `${r === null ? '–' : `<span class="${cls(r)}">${num(r)}R</span>`}${rr ? ` <span class="dim">(plan 1:${num(rr, 1)})</span>` : ''}`;
  };
  ['#entry', '#sl', '#tp', '#exit'].forEach(s => $(s).addEventListener('input', calcR));
  calcR();

  // capturas
  const drawShots = async () => {
    const box = $('#shots');
    box.innerHTML = '';
    for (const iid of imgs) {
      const p = pending.find(x => x.id === iid);
      const u = p ? (p.url ||= URL.createObjectURL(p.blob)) : await imgURL(iid);
      const d = document.createElement('div');
      d.className = 'shot';
      d.innerHTML = `<img src="${u}" alt=""><button type="button" title="Quitar">✕</button>`;
      d.querySelector('img').onclick = () => lightbox(u);
      d.querySelector('button').onclick = () => { imgs.splice(imgs.indexOf(iid), 1); if (!p) removed.push(iid); drawShots(); };
      box.appendChild(d);
    }
  };
  const addFiles = async files => {
    for (const f of files) {
      if (!f.type.startsWith('image/')) continue;
      const blob = await shrinkImage(f);
      const iid = uid();
      pending.push({ id: iid, blob });
      imgs.push(iid);
    }
    drawShots();
  };
  const onPaste = e => {
    const files = [...(e.clipboardData?.items || [])].filter(i => i.kind === 'file').map(i => i.getAsFile()).filter(Boolean);
    if (files.length) { e.preventDefault(); addFiles(files); toast('Captura pegada'); }
  };
  document.addEventListener('paste', onPaste);
  const drop = $('#drop');
  drop.onclick = () => $('#file').click();
  $('#file').onchange = e => addFiles([...e.target.files]);
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); addFiles([...e.dataTransfer.files]); };
  drawShots();

  const pnlOut = () => {
    const r = segVal('#res'), a = parseFloat($('#amt').value.replace(/\s/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));
    if (r === 'open' || isNaN(a)) return r === 'open' ? (t.status === 'open' ? t.pnl || '' : '') : '';
    return String(r === 'loss' ? -Math.abs(a) : Math.abs(a));
  };
  $('#tSave').onclick = async () => {
    const v = s => $(s).value.trim();
    if (!v('#symbol')) { $('#symbol').focus(); toast('Escribe o elige el activo'); return; }
    const upd = {
      ...t,
      date: v('#date') || localInput(), symbol: v('#symbol').toUpperCase(), side: segVal('#side'), status: segVal('#res') === 'open' ? 'open' : 'closed', origin: segVal('#origin'),
      entry: v('#entry'), sl: v('#sl'), tp: v('#tp'), exit: v('#exit'), size: v('#size'), pnl: pnlOut(), fees: v('#fees'),
      setup: v('#setup'), timeframe: v('#timeframe'), session: v('#session'), emotion: v('#emotion'),
      mistakes: [...el.querySelectorAll('#mistakes .on')].map(b => b.dataset.m),
      rating: el.querySelectorAll('#rating .on').length,
      tags: v('#tags').split(',').map(x => x.trim()).filter(Boolean),
      notes: $('#notes').value, images: imgs, updated: new Date().toISOString(),
    };
    for (const p of pending) if (imgs.includes(p.id)) await db.put('images', { id: p.id, tradeId: t.id, blob: p.blob, created: new Date().toISOString() });
    for (const r of removed) await db.del('images', r);
    await db.put('trades', upd);
    close(); toast('Operación guardada'); onDone && onDone();
  };
  $('#tDel')?.addEventListener('click', async () => {
    if (!$('#tDel').dataset.sure) { $('#tDel').dataset.sure = 1; $('#tDel').textContent = '¿Seguro? Pulsa otra vez'; return; }
    for (const iid of t.images || []) await db.del('images', iid);
    await db.del('trades', t.id);
    close(); toast('Operación eliminada'); onDone && onDone();
  });
}

// ---------------------------------------------------------------- importación MT5
export function tradeFromMt5(x) {
  const fees = (x.commission || 0) + (x.swap || 0) + (x.fee || 0);
  return {
    id: 'mt5-' + x.position, source: 'mt5', mt5Position: x.position, status: 'closed',
    date: localInput(new Date(x.open_time)), closeDate: x.close_time,
    symbol: x.symbol, side: x.side, size: String(x.volume),
    entry: String(+x.open_price.toFixed(5)), exit: String(+x.close_price.toFixed(5)),
    pnl: String(+(x.profit + fees).toFixed(2)), fees: '', feesIncluded: true,
    origin: x.origin || 'manual', via: x.via || '', magic: x.magic || 0, ea: x.ea || '',
    notes: '', images: [], tags: [], mistakes: [], rating: 0, created: new Date().toISOString(),
  };
}
// agrega las operaciones de MT5 que falten (id fijo mt5-<posición>: nunca se duplican) y completa bot/manual
export async function importMt5Trades(list) {
  const existing = await db.all('trades');
  const byPos = new Map(existing.filter(t => t.mt5Position).map(t => [String(t.mt5Position), t]));
  let n = 0;
  for (const x of list) {
    const had = byPos.get(String(x.position));
    if (had) {
      if (!had.origin && x.origin) await db.put('trades', { ...had, origin: x.origin, via: x.via || '', magic: x.magic || 0, ea: x.ea || '' });
      continue;
    }
    await db.put('trades', tradeFromMt5(x));
    n++;
  }
  return n;
}

// ---------------------------------------------------------------- respaldo
export async function exportBackup() {
  const trades = await db.all('trades');
  const imgs = [];
  for (const t of trades) for (const iid of t.images || []) {
    const i = await db.get('images', iid);
    if (i) imgs.push({ id: iid, tradeId: t.id, data: await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(i.blob); }) });
  }
  const ls = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('tradenote.') && !/Cache|Mirror/.test(k)) ls[k] = localStorage.getItem(k); }
  const blob = new Blob([JSON.stringify({ app: 'tradenote', v: 1, exported: new Date().toISOString(), trades, images: imgs, localStorage: ls })], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `tradenote-respaldo-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
}
export async function importBackup(file) {
  const j = JSON.parse(await file.text());
  if (j.app !== 'tradenote') throw new Error('No es un respaldo de TradeNote');
  for (const t of j.trades || []) await db.put('trades', t);
  for (const i of j.images || []) await db.put('images', { id: i.id, tradeId: i.tradeId, blob: await (await fetch(i.data)).blob() });
  for (const [k, v] of Object.entries(j.localStorage || {})) localStorage.setItem(k, v);
  return (j.trades || []).length;
}
export async function exportCSV() {
  const trades = await loadTrades();
  const cols = ['date', 'symbol', 'side', 'status', 'size', 'entry', 'sl', 'tp', 'exit', 'pnl', 'fees', 'setup', 'timeframe', 'session', 'emotion', 'rating', 'mistakes', 'tags', 'notes'];
  const q = v => `"${String(Array.isArray(v) ? v.join('|') : v ?? '').replace(/"/g, '""')}"`;
  const csv = [cols.join(',') + ',R', ...trades.map(t => cols.map(c => q(t[c])).join(',') + ',' + (rMultiple(t) ?? ''))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' }));
  a.download = 'tradenote-operaciones.csv';
  a.click();
}
