// Diario de trading: operaciones, capturas, estadísticas.
import { db, uid, settings, esc, num, money, cls, modal, toast, lightbox, lineChart, localInput, shrinkImage, fmtDate } from './util.js';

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
      <button class="btn primary d-only" id="jNew"><svg class="ic"><use href="#i-plus"/></svg>Operación</button></div>
    <div class="filters" style="margin-bottom:16px">
      <select id="fMonth"><option value="">Todos los meses</option>${months.map(m => `<option ${m === filt.month ? 'selected' : ''} value="${m}">${monthName(m)}</option>`).join('')}</select>
      <select id="fSym"><option value="">Todos los activos</option>${symbols.map(x => `<option ${x === filt.symbol ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
      <select id="fRes">
        <option value="">Todas</option><option value="win" ${filt.result === 'win' ? 'selected' : ''}>Ganadoras</option>
        <option value="loss" ${filt.result === 'loss' ? 'selected' : ''}>Perdedoras</option><option value="open" ${filt.result === 'open' ? 'selected' : ''}>Abiertas</option></select>
      <select id="fOri"><option value="">Bot y manual</option><option value="bot" ${filt.origin === 'bot' ? 'selected' : ''}>🤖 Solo bot</option><option value="manual" ${filt.origin === 'manual' ? 'selected' : ''}>✋ Solo manual</option></select>
      <input id="fQ" placeholder="Buscar en notas…" value="${esc(filt.q)}" style="width:190px">
    </div>

    <div class="grid g4">
      ${stat('P&L neto', money(s.total), `${s.n} cerradas · ${s.open} abiertas`, cls(s.total))}
      ${stat('Win rate', s.winRate === null ? '–' : num(s.winRate, 1) + '%', s.n ? `${Math.round((s.winRate / 100) * s.n)} G / ${s.n - Math.round((s.winRate / 100) * s.n)} P` : '')}
      ${stat('Profit factor', s.pf === null ? '–' : s.pf === Infinity ? '∞' : num(s.pf), 'Ganancia bruta / pérdida bruta')}
      ${stat('R promedio', s.avgR === null ? '–' : num(s.avgR) + 'R', 'Necesita entrada, SL y salida', cls(s.avgR))}
      ${stat('Esperanza', s.expectancy === null ? '–' : money(s.expectancy), 'Por operación', cls(s.expectancy))}
      ${stat('Máx. drawdown', money(s.maxDD), 'Sobre el P&L del filtro', s.maxDD < 0 ? 'down' : '')}
    </div>

    ${botVsManual(list)}

    <div class="grid g2" style="margin-top:14px">
      <div class="card"><div class="section-title">Curva de resultados</div><canvas class="chart" id="eqChart"></canvas></div>
      <div class="card"><div class="section-title">${filt.month ? monthName(filt.month) : 'Mes actual'} por día</div><div id="heat"></div></div>
    </div>

    <div class="section-title" style="margin-top:22px">Operaciones (${list.length})</div>
    <div class="trades" id="tList">${list.length ? '' : `<div class="empty card">Aún no hay operaciones aquí. Pulsa <b>+ Operación</b> o importa desde MT5.</div>`}</div>`;

  lineChart(view.querySelector('#eqChart'), s.curve, { color: s.total >= 0 ? '#3ddc84' : '#ff5b5b' });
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
      <div class="pnl ${cls(p)}">${p === null ? (t.status === 'open' ? '<span class="chip">abierta</span>' : '–') : money(p)}<small>${r === null ? '' : num(r) + 'R'}</small></div>`;
    el.onclick = () => openTrade(t.id, () => renderJournal(view));
    tl.appendChild(el);
    const th = el.querySelector('.thumbs');
    for (const id of (t.images || []).slice(0, 4)) {
      const u = await imgURL(id);
      if (u) th.insertAdjacentHTML('beforeend', `<img src="${u}" alt="">`);
    }
  }

  const re = () => renderJournal(view);
  view.querySelector('#fMonth').onchange = e => { filt.month = e.target.value; re(); };
  view.querySelector('#fSym').onchange = e => { filt.symbol = e.target.value; re(); };
  view.querySelector('#fRes').onchange = e => { filt.result = e.target.value; re(); };
  view.querySelector('#fOri').onchange = e => { filt.origin = e.target.value; re(); };
  view.querySelector('#fQ').onchange = e => { filt.q = e.target.value; re(); };
  view.querySelector('#jNew').onclick = () => openTrade(null, re);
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
  const { el, close } = modal(`
    <div class="mh"><h2>${id ? 'Editar operación' : 'Nueva operación'}</h2>
      ${id ? '<button class="btn danger sm" id="tDel">Eliminar</button>' : ''}<button class="btn ghost" data-close>✕</button></div>
    <div class="form">
      <label class="f">Fecha y hora<input type="datetime-local" id="date" value="${esc(t.date)}"></label>
      <label class="f">Activo<input id="symbol" list="symList" placeholder="XAUUSD, EURUSD, USDCOP…" value="${esc(t.symbol)}"></label>
      <div class="f">Dirección<div class="seg" id="side"><button type="button" data-v="buy" class="buy ${t.side !== 'sell' ? 'on' : ''}">Compra</button><button type="button" data-v="sell" class="sell ${t.side === 'sell' ? 'on' : ''}">Venta</button></div></div>
      <div class="f">Quién operó<div class="seg" id="origin"><button type="button" data-v="manual" class="${t.origin !== 'bot' ? 'on' : ''}">✋ Yo</button><button type="button" data-v="bot" class="bot ${t.origin === 'bot' ? 'on' : ''}">🤖 Bot</button></div></div>
      <div class="f">Estado<div class="seg" id="status"><button type="button" data-v="closed" class="${t.status !== 'open' ? 'on' : ''}">Cerrada</button><button type="button" data-v="open" class="${t.status === 'open' ? 'on' : ''}">Abierta</button></div></div>
      <label class="f">Entrada<input id="entry" type="number" step="any" value="${esc(t.entry ?? '')}"></label>
      <label class="f">Stop loss<input id="sl" type="number" step="any" value="${esc(t.sl ?? '')}"></label>
      <label class="f">Take profit<input id="tp" type="number" step="any" value="${esc(t.tp ?? '')}"></label>
      <label class="f">Salida<input id="exit" type="number" step="any" value="${esc(t.exit ?? '')}"></label>
      <label class="f">Lotes / tamaño<input id="size" type="number" step="any" value="${esc(t.size ?? '')}"></label>
      <label class="f">Resultado (${esc(st.currency)})<input id="pnl" type="number" step="any" value="${esc(t.pnl ?? '')}" placeholder="+120 o -45"></label>
      <label class="f">Comisiones / swap<input id="fees" type="number" step="any" value="${esc(t.fees ?? '')}"></label>
      <div class="f">R calculado<div class="mono" id="rOut" style="padding:9px 0;font-weight:700">–</div></div>
      <label class="f">Setup<input id="setup" list="setupList" value="${esc(t.setup || '')}"></label>
      <label class="f">Temporalidad<select id="timeframe">${opt(['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1'], t.timeframe)}</select></label>
      <label class="f">Sesión<select id="session">${opt(SESSIONS, t.session)}</select></label>
      <label class="f">Emoción<select id="emotion">${opt(EMOTIONS, t.emotion)}</select></label>
      <div class="f c2">Errores<div class="row" id="mistakes" style="gap:6px">${MISTAKES.map(m => `<button type="button" class="chip ${(t.mistakes || []).includes(m) ? 'on' : ''}" data-m="${esc(m)}">${esc(m)}</button>`).join('')}</div></div>
      <div class="f">Calidad de ejecución<div class="stars" id="rating">${[1, 2, 3, 4, 5].map(i => `<button type="button" data-r="${i}" class="${i <= (t.rating || 0) ? 'on' : ''}">★</button>`).join('')}</div></div>
      <label class="f">Etiquetas<input id="tags" placeholder="noticia, A+, …" value="${esc((t.tags || []).join(', '))}"></label>
      <label class="f c4">Notas (plan, por qué entré, qué aprendí)<textarea id="notes">${esc(t.notes || '')}</textarea></label>
      <div class="c4">
        <div class="drop" id="drop"><span class="mouse-only">📷 Arrastra capturas aquí, pégalas con <b>Ctrl+V</b> o <u>haz clic para elegir</u></span><span class="touch-only">📷 Toca para agregar capturas de la galería o la cámara</span>
          <input type="file" id="file" accept="image/*" multiple hidden></div>
        <div class="shots" id="shots"></div>
      </div>
    </div>
    <datalist id="symList">${['XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'USDCOP', 'US30', 'NAS100', 'SPX500', 'BTCUSD', 'USOIL', 'GBPJPY', 'AUDUSD', 'USDCAD'].map(x => `<option>${x}</option>`).join('')}</datalist>
    <datalist id="setupList">${st.setups.map(x => `<option>${esc(x)}</option>`).join('')}</datalist>
    <div class="mfoot"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="tSave">Guardar operación</button></div>`,
  { onClose: () => document.removeEventListener('paste', onPaste) });

  const $ = s => el.querySelector(s);
  const segVal = s => $(s + ' .on')?.dataset.v;
  el.querySelectorAll('.seg').forEach(sg => sg.querySelectorAll('button').forEach(b => b.onclick = () => { sg.querySelectorAll('button').forEach(x => x.classList.remove('on')); b.classList.add('on'); calcR(); }));
  el.querySelectorAll('#mistakes .chip').forEach(b => b.onclick = () => b.classList.toggle('on'));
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

  $('#tSave').onclick = async () => {
    const v = s => $(s).value.trim();
    const upd = {
      ...t,
      date: v('#date'), symbol: v('#symbol').toUpperCase(), side: segVal('#side'), status: segVal('#status'), origin: segVal('#origin'),
      entry: v('#entry'), sl: v('#sl'), tp: v('#tp'), exit: v('#exit'), size: v('#size'), pnl: v('#pnl'), fees: v('#fees'),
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
