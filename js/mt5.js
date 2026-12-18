// Cuenta: seguimiento de MT5. En vivo desde el PC, o desde tu repo privado (sincronización en la nube / PC) en el celular.
import { api, settings, esc, num, money, cls, toast, fmtDate, hasServer, store, lineChart, ghConfig, ghLive } from './util.js';
import { importMt5Trades, originBadge, isBot, loadTrades, netPnl } from './journal.js';
import qrcode from './vendor/qrcode.mjs';

let timer = null;
export function stopMt5() { clearInterval(timer); timer = null; }
const isPC = () => ['localhost', '127.0.0.1'].includes(location.hostname);

function keepEquity(eq) {
  const hist = store('equityHist') || [];
  const last = hist.at(-1);
  if (!last || Date.now() - last[0] > 5 * 60 * 1000) { hist.push([Date.now(), eq]); store('equityHist', hist.slice(-500)); }
}
// cuenta actual: del PC si está; si no, la última publicada en tu repo
export async function mt5Snapshot() {
  if (await hasServer()) {
    try {
      const a = await api('/api/mt5/account', 8000);
      if (a.ok) { store('mt5Last', { t: Date.now(), account: a.account }); keepEquity(a.account.equity); return { ...a, live: true }; }
    } catch {}
  }
  const l = await cloudLive();
  return l?.account ? { ok: true, account: l.account, live: false, updated: l.updated, source: l.source } : { ok: false, error: 'sin cuenta' };
}
let liveCache = { t: 0, v: null };
async function cloudLive(force) {
  if (!ghConfig()) return null;
  if (!force && Date.now() - liveCache.t < 45000) return liveCache.v;
  const v = await ghLive();
  liveCache = { t: Date.now(), v };
  if (v?.account) { const hist = store('equityHist') || []; if (!hist.length || new Date(v.updated) - hist.at(-1)[0] > 60000) { hist.push([new Date(v.updated).getTime(), v.account.equity]); store('equityHist', hist.slice(-500)); } }
  return v;
}
export function ago(iso) {
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 1) return 'hace un momento';
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  return h < 48 ? `hace ${h} h` : `hace ${Math.round(h / 24)} días`;
}

export async function renderMt5(view) {
  stopMt5();
  view.innerHTML = `
    <div class="page-head"><div><h1 class="page-title">Cuenta</h1><p class="page-sub">Tu cuenta de MetaTrader 5 en vivo</p></div><span class="spacer"></span>
      <span class="dim" id="mtStamp" style="font-size:13px"></span></div>
    <div id="mtBody"><div class="card"><div class="muted">Conectando con MetaTrader 5…</div></div></div>
    <div id="phoneCard" style="margin-top:14px"></div>`;
  const body = view.querySelector('#mtBody');
  renderPhone(view.querySelector('#phoneCard'));

  const srv = await hasServer();
  let health = null;
  if (srv) { try { health = await api('/api/health', 8000); } catch {} }
  if (!health?.mt5) {
    if (ghConfig()) return renderCloud(view, body, srv && health && !health.mt5);
    if (!srv) { body.innerHTML = setupCloud(); return; }
    if (!health) { body.innerHTML = setup(isPC() ? 'El programa de TradeNote no está corriendo. Abre <b>iniciar.bat</b>.' : 'No se encuentra el PC. Revisa que esté encendido con TradeNote abierto y en la misma wifi.'); return; }
    body.innerHTML = setup(health.mt5_pkg ? 'Abre MetaTrader 5 en el PC e inicia sesión en tu cuenta. TradeNote se conecta solo.' : 'Falta el conector de MT5. Cierra la ventana negra y abre de nuevo <b>iniciar.bat</b>: lo instala solo.');
    timer = setInterval(async () => { const h = await api('/api/health', 6000).catch(() => null); if (h?.mt5) renderMt5(view); }, 8000);
    return;
  }

  const tick = async () => {
    if (!document.body.contains(body)) return stopMt5();
    const [a, p] = await Promise.all([mt5Snapshot(), api('/api/mt5/positions', 8000).catch(() => ({ ok: false }))]);
    if (!a.ok) { body.innerHTML = setup(esc(a.error)); return; }
    body.innerHTML = accountHTML(a.account, p.positions || [], '<span class="chip live">● en vivo</span>') +
      `<div class="card" style="margin-top:14px" id="mtHist"><div class="section-title">Cerradas (30 días)</div><div class="muted">Cargando…</div></div>`;
    drawSpark(body);
    view.querySelector('#mtStamp').textContent = 'Actualizado ' + new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    loadHist(body);
  };
  await tick();
  timer = setInterval(() => { if (document.visibilityState === 'visible') tick(); }, Math.max(2, settings().mt5Poll) * 1000);
}

function accountHTML(ac, pos, badge) {
  const cur = ac.currency;
  const flo = ac.profit || 0;
  const plain = v => money(v, cur).replace('+', '');
  const nb = pos.filter(isBot).length;
  return `
      <div class="hero">
        <div class="row"><span class="lbl">Equidad · ${esc(ac.server || '')} · ${esc(ac.login)}</span><span class="spacer"></span>${badge}</div>
        <div class="big">${plain(ac.equity)}</div>
        <div class="sub">Balance ${plain(ac.balance)} · <span class="${cls(flo)}">${money(flo, cur)} flotante</span></div>
        <div class="hero-stats"><div>Margen libre<b>${plain(ac.margin_free)}</b></div><div>Nivel de margen<b>${ac.margin_level ? num(ac.margin_level, 0) + '%' : '—'}</b></div><div>Apalancamiento<b>1:${esc(ac.leverage)}</b></div><div>Posiciones<b>${pos.length}${nb ? ` <span class="dim" style="font-size:13px">(${nb} 🤖)</span>` : ''}</b></div></div>
        <canvas id="eqSpark"></canvas>
      </div>
      <div class="card" style="margin-top:14px"><div class="section-title">Posiciones abiertas</div>
        ${pos.length ? `<div class="trades">${pos.map(x => `<div class="trade ${x.profit >= 0 ? 'win' : 'loss'}${isBot(x) ? ' is-bot' : ''}" style="cursor:default">
            <div class="av${isBot(x) ? ' bot' : ''}">${isBot(x) ? '🤖' : esc(x.symbol.slice(0, 3))}</div>
            <div><div class="t1"><span class="sym">${esc(x.symbol)}</span><span class="side ${x.side}">${x.side === 'buy' ? 'COMPRA' : 'VENTA'}</span><span class="chip">${x.volume} lotes</span>${originBadge({ ...x, source: 'mt5' })}</div>
              <div class="t2">${x.price_open} → ${x.price_current}${x.sl ? ` · SL ${x.sl}` : ''}${x.tp ? ` · TP ${x.tp}` : ''}</div></div>
            <div class="pnl ${cls(x.profit + x.swap)}">${money(x.profit + x.swap, cur)}</div></div>`).join('')}</div>`
        : '<div class="muted">Sin posiciones abiertas.</div>'}
      </div>`;
}
function drawSpark(body) {
  const eh = (store('equityHist') || []).map(x => x[1]);
  if (eh.length > 2) lineChart(body.querySelector('#eqSpark'), eh, { zero: false, color: '#f6b73c' });
}

// celular o PC sin MT5: lee la última foto de la cuenta guardada en tu repo privado
async function renderCloud(view, body, pcWithoutMt5) {
  const tick = async force => {
    if (!document.body.contains(body)) return stopMt5();
    const l = await cloudLive(force);
    if (!l || l.error || !l.account) {
      body.innerHTML = `<div class="card big"><div class="notice ${l?.error ? 'warn' : ''}">${l?.error ? 'No se pudo leer tu repositorio: ' + esc(l.error) : 'Tu repositorio aún no tiene datos de la cuenta.'}</div>
        <p class="muted" style="line-height:1.6;margin:16px 0 0">Los datos llegan de una de estas dos formas:<br>
        ☁️ <b>Nube (sin PC)</b>: GitHub abre MT5 con tu contraseña de <i>solo lectura</i> cada ~30 min. Se activa con los secretos del repositorio (ver Ajustes → Sincronización).<br>
        🖥️ <b>PC</b>: abre <b>iniciar.bat</b> con MT5 abierto y conecta el repositorio en Ajustes; publica cada pocos segundos.</p></div>`;
      return;
    }
    const src = l.source === 'nube' ? '☁️ nube' : '🖥️ PC';
    const old = Date.now() - new Date(l.updated) > 90 * 60000;
    body.innerHTML = accountHTML(l.account, l.positions || [], `<span class="chip ${old ? '' : 'live'}">${old ? '○' : '●'} ${src}</span>`) +
      `<div class="card" style="margin-top:14px" id="mtHist"></div>`;
    drawSpark(body);
    view.querySelector('#mtStamp').textContent = `Actualizado ${ago(l.updated)} · ${src}`;
    const box = body.querySelector('#mtHist');
    const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    const tr = (await loadTrades()).filter(t => t.source === 'mt5' && (t.date || '') >= since);
    const tot = tr.reduce((a, t) => a + (netPnl(t) || 0), 0);
    box.innerHTML = `<div class="row" style="margin-bottom:12px"><div class="section-title" style="margin:0">Cerradas (30 días)</div><span class="spacer"></span><b class="num ${cls(tot)}">${money(tot)}</b></div>
      ${tr.length ? `<table class="tbl"><tbody>${tr.slice(0, 50).map(t => `<tr><td class="t">${fmtDate(new Date(t.date), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td><td><b>${esc(t.symbol)}</b> <span class="side ${t.side}">${t.side === 'buy' ? 'C' : 'V'}</span> ${isBot(t) ? '🤖' : '✋'}</td><td class="n dim d-only">${esc(t.size)}</td><td class="n ${cls(netPnl(t))}">${money(netPnl(t))}</td></tr>`).join('')}</tbody></table>
      <p class="dim" style="font-size:12.5px;margin:12px 0 0">Ya están en tu diario: ábrelas allí para agregar captura y notas.</p>` : '<div class="muted">Sin operaciones cerradas de MT5 en 30 días.</div>'}
      ${pcWithoutMt5 ? '<p class="dim" style="font-size:12.5px;margin:12px 0 0">Para verla en vivo aquí, abre MetaTrader 5 en este PC.</p>' : ''}`;
  };
  await tick(true);
  timer = setInterval(() => { if (document.visibilityState === 'visible') tick(true); }, 60000);
}

function setupCloud() {
  return `<div class="card big">
    <div class="section-title">Conecta tu cuenta</div>
    <p class="muted" style="margin-top:0;line-height:1.6">La app MT5 del celular no deja que otras apps lean la cuenta. TradeNote la lee de MetaTrader 5 y la guarda en <b>tu repositorio privado de GitHub</b> (gratis), y desde ahí la ves en cualquier celular.</p>
    <ol class="steps" style="margin-top:12px">
      <li><span>Ve a <a href="#ajustes">Ajustes → Sincronización</a> y conecta tu repositorio privado (2 minutos).</span></li>
      <li><span>Elige de dónde salen los datos: <b>☁️ nube</b> (sin PC, cada ~30 min) o <b>🖥️ PC</b> con iniciar.bat (al instante).</span></li>
    </ol>
    <p class="dim" style="font-size:13px;margin:18px 0 0">Solo lectura: TradeNote nunca abre ni cierra operaciones.</p>
  </div>`;
}

let histT = 0, histHtml = '';
async function loadHist(body) {
  const box = body.querySelector('#mtHist');
  const bind = () => box.querySelector('#mtImport')?.addEventListener('click', importNow);
  if (Date.now() - histT < 60000 && histHtml) { box.innerHTML = histHtml; bind(); return; }
  const h = await api('/api/mt5/history?days=30').catch(() => ({ ok: false }));
  if (!h.ok) { box.innerHTML = '<div class="section-title">Cerradas</div><div class="muted">No se pudo leer el historial.</div>'; return; }
  const tr = h.trades;
  const tot = tr.reduce((a, x) => a + x.profit + x.commission + x.swap + (x.fee || 0), 0);
  histHtml = `<div class="row" style="margin-bottom:12px"><div class="section-title" style="margin:0">Cerradas (30 días)</div><span class="spacer"></span><b class="num ${cls(tot)}">${money(tot)}</b></div>
    ${tr.length ? `<table class="tbl"><tbody>
    ${tr.slice(0, 50).map(x => { const n = x.profit + x.commission + x.swap + (x.fee || 0); return `<tr><td class="t">${fmtDate(new Date(x.close_time), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td><td><b>${esc(x.symbol)}</b> <span class="side ${x.side}">${x.side === 'buy' ? 'C' : 'V'}</span> ${isBot(x) ? '🤖' : '✋'}</td><td class="n dim d-only">${x.volume}</td><td class="n ${cls(n)}">${money(n)}</td></tr>`; }).join('')}
    </tbody></table>
    <button class="btn block" id="mtImport" style="margin-top:14px">Pasar estas operaciones al diario</button>` : '<div class="muted">Sin operaciones cerradas en 30 días.</div>'}`;
  histT = Date.now();
  box.innerHTML = histHtml;
  bind();
}

async function importNow() {
  try {
    const h = await api('/api/mt5/history?days=90');
    if (!h.ok) throw new Error(h.error);
    const n = await importMt5Trades(h.trades);
    toast(n ? `${n} operaciones nuevas en tu diario. Agrégales captura y notas.` : 'Tu diario ya tiene todas estas operaciones.', 4000);
  } catch (e) { toast('No se pudo importar: ' + e.message, 4000); }
}

function setup(reason) {
  return `<div class="card big">
    <div class="notice warn">${reason}</div>
    <ol class="steps" style="margin-top:20px">
      <li><span>Abre <b>iniciar.bat</b> en el PC. La primera vez instala lo necesario solo (tarda 1–2 minutos).</span></li>
      <li><span>Abre <b>MetaTrader 5</b> e inicia sesión en tu cuenta.</span></li>
      <li><span>Listo: aquí verás balance, equidad y posiciones en vivo.</span></li>
    </ol>
    <p class="dim" style="font-size:13px;margin:18px 0 0">Solo lectura: TradeNote nunca abre ni cierra operaciones.</p>
  </div>`;
}

// ---------------------------------------------------------------- celular
async function renderPhone(box) {
  if (!(await hasServer())) return;
  if (!isPC()) {
    box.innerHTML = `<div class="card"><div class="row"><span class="chip live">● conectado al PC</span><span class="muted" style="font-size:13px">Tu diario y tu cuenta son los mismos que en el PC.</span></div></div>`;
    return;
  }
  let lan;
  try { lan = await api('/api/lan', 6000); } catch { return; }
  if (!lan.ips?.length) return;
  const url = `http://${lan.ips[0]}:${lan.port}/?k=${lan.token}`;
  const q = qrcode(0, 'M'); q.addData(url); q.make();
  box.innerHTML = `<div class="card big">
    <div class="row" style="gap:24px;align-items:center">
      <div class="qr">${q.createSvgTag({ cellSize: 4, margin: 0, scalable: true })}</div>
      <div style="min-width:0;flex:1 1 280px">
        <h3 style="margin:0 0 6px">Úsalo en tu celular</h3>
        <p class="muted" style="margin:0 0 12px;line-height:1.6">Escanea el código con la cámara del celular (conectado a la misma wifi). Verás tu diario, el calendario y tu cuenta MT5 en vivo. Luego, en el menú del navegador, elige <b>“Agregar a la pantalla de inicio”</b>.</p>
        <div class="row"><code style="word-break:break-all">${esc(url)}</code><button class="btn sm" id="cpUrl">Copiar</button></div>
      </div>
    </div>
    <p class="dim" style="font-size:12.5px;margin:16px 0 0;line-height:1.55">La app MT5 del celular no deja que otras apps lean la cuenta, así que TradeNote la lee del MT5 de tu PC. El PC debe estar encendido con TradeNote y MT5 abiertos.
    Si Windows pregunta si Python puede usar la red, elige <b>Permitir</b> en redes privadas. Para verlo fuera de casa, instala Tailscale (gratis) en el PC y en el celular y abre la dirección que empieza por 100.</p>
  </div>`;
  box.querySelector('#cpUrl').onclick = () => { navigator.clipboard?.writeText(url); toast('Dirección copiada'); };
}
