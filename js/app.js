import { settings, saveSettings, esc, num, money, cls, toast, fmtDate, fmtTime, dayKey, TZ_CO, db, lineChart, hasServer } from './util.js';
import qrcode from './vendor/qrcode.mjs';
import { renderJournal, openTrade, loadTrades, stats, netPnl, exportBackup, importBackup, exportCSV, isBot, avClass, curvePoints } from './journal.js';
import { equityChart } from './charts.js';
import { renderCalendar, loadCalendar, summaryText } from './calendar.js';
import { renderMacro, macroBrief, loadQuotes, QNAMES, nextMeetings, shortDate, sessionStatus } from './macro.js';
import { renderMt5, stopMt5, mt5Snapshot } from './mt5.js';

const view = document.getElementById('view');
const routes = { inicio: renderHome, diario: renderJournal, calendario: renderCalendar, mercados: renderMacro, cuenta: renderMt5, ajustes: renderSettings };
const ALIAS = { macro: 'mercados', mt5: 'cuenta' };

async function route() {
  let tab = (location.hash.slice(1) || 'inicio').split('?')[0];
  tab = ALIAS[tab] || tab;
  const fn = routes[tab] || renderHome;
  document.querySelectorAll('[data-tab]').forEach(a => a.classList.toggle('active', a.dataset.tab === tab));
  if (tab !== 'cuenta') stopMt5();
  window.scrollTo(0, 0);
  view.style.animation = 'none'; void view.offsetWidth; view.style.animation = '';
  try { await fn(view); } catch (e) { console.error(e); view.innerHTML = `<div class="notice warn">Error: ${esc(e.message)}</div>`; }
}
window.addEventListener('hashchange', route);
const refreshCurrent = () => route();
const newTrade = () => openTrade(null, refreshCurrent);
document.getElementById('btnNewTrade').onclick = newTrade;
document.getElementById('navPlus').onclick = newTrade;

// ---------------------------------------------------------------- inicio
function greeting() {
  const h = +new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: TZ_CO }).format(new Date());
  return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
}

async function renderHome(v) {
  const hoy = fmtDate(new Date(), { weekday: 'long', day: 'numeric', month: 'long' });
  const ses = sessionStatus();
  v.innerHTML = `
    <div class="page-head"><div><h1 class="page-title">${greeting()}</h1>
      <p class="page-sub">${esc(hoy.charAt(0).toUpperCase() + hoy.slice(1))} · ${ses.map(s => `<span class="${s.isOpen ? 'up' : ''}">${s.isOpen ? '●' : '○'} ${s.name.split(' ')[0]}</span>`).join(' &nbsp;')}</p></div></div>
    <div class="grid g2">
      <div id="hHero"></div>
      <div class="card big" id="hCal"><div class="section-title">Hoy en la agenda</div><div class="muted">Cargando…</div></div>
    </div>
    <div style="margin-top:22px">
      <div class="row" style="margin-bottom:10px"><div class="section-title" style="margin:0">Mercados ahora</div><span class="spacer"></span><a href="#mercados" style="font-size:13px">Ver todo</a></div>
      <div class="hscroll" id="hQuotes"><div class="qt"><div class="k">Cargando…</div></div></div>
    </div>
    <div class="grid g2" style="margin-top:14px">
      <div class="card big" id="hMacro"><div class="section-title">El mundo en 30 segundos</div><div class="muted">Cargando…</div></div>
      <div class="card big" id="hLast"></div>
    </div>`;

  // diario + tarjeta principal
  const trades = await loadTrades();
  const month = new Date().toISOString().slice(0, 7);
  const sm = stats(trades.filter(t => (t.date || '').startsWith(month)));
  const drawHero = (acc, snap = {}) => {
    const box = v.querySelector('#hHero'); if (!box) return;
    if (acc) {
      box.innerHTML = `<div class="hero"><div class="row"><span class="lbl">Equidad MT5 · ${esc(acc.login)}</span><span class="spacer"></span><span class="chip live">● en vivo</span></div>
        <div class="big">${money(acc.equity, acc.currency).replace('+', '')}</div>
        <div class="sub"><span class="${cls(acc.profit)}">${money(acc.profit, acc.currency)} flotante</span> · balance ${money(acc.balance, acc.currency).replace('+', '')}</div>
        <div class="hero-stats"><div>P&L del mes<b class="${cls(sm.total)}">${money(sm.total)}</b></div><div>Win rate<b>${sm.winRate === null ? '—' : num(sm.winRate, 0) + '%'}</b></div><div>Operaciones<b>${sm.n}</b></div></div>
        <div id="heroSpark" class="herochart"></div></div>`;
    } else {
      box.innerHTML = `<div class="hero"><span class="lbl">Resultado del mes</span>
        <div class="big ${cls(sm.total)}">${money(sm.total)}</div>
        <div class="sub">${sm.n} operaciones cerradas${sm.n ? ` · profit factor ${sm.pf === Infinity ? '∞' : num(sm.pf ?? 0)}` : ''}</div>
        <div class="hero-stats"><div>Win rate<b>${sm.winRate === null ? '—' : num(sm.winRate, 0) + '%'}</b></div><div>R promedio<b>${sm.avgR === null ? '—' : num(sm.avgR) + 'R'}</b></div><div>Mejor día<b>${bestDay(trades, month)}</b></div></div>
        <div id="heroSpark" class="herochart"></div></div>`;
    }
    const pts = curvePoints(trades.filter(t => (t.date || '').startsWith(month)));
    if (pts.length > 1) equityChart(box.querySelector('#heroSpark'), pts, { height: 170 });
  };
  drawHero(null);
  mt5Snapshot().then(r => { if (r.ok) drawHero(r.account, r); });

  const last = trades.slice(0, 5);
  v.querySelector('#hLast').innerHTML = `<div class="row" style="margin-bottom:12px"><div class="section-title" style="margin:0">Últimas operaciones</div><span class="spacer"></span><a href="#diario" style="font-size:13px">Diario</a></div>` +
    (last.length ? `<div class="trades">${last.map(t => { const p = netPnl(t); return `<div class="trade ${p > 0 ? 'win' : p < 0 ? 'loss' : ''}${isBot(t) ? ' is-bot' : ''}" data-id="${t.id}"><div class="${avClass(t)}">${isBot(t) ? '🤖' : esc((t.symbol || '?').slice(0, 3))}</div>
      <div><div class="t1"><span class="sym">${esc(t.symbol)}</span><span class="side ${t.side}">${t.side === 'sell' ? 'VENTA' : 'COMPRA'}</span>${isBot(t) ? '<span class="chip bot">🤖</span>' : t.source === 'mt5' ? '<span class="chip manual">✋</span>' : ''}</div><div class="t2">${t.date ? fmtDate(new Date(t.date), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}</div></div>
      <div class="pnl ${cls(p)}">${p === null ? (t.status === 'open' ? 'abierta' : '–') : money(p)}</div></div>`; }).join('')}</div>`
      : `<div class="onboard"><div class="section-title">Empieza en 3 pasos</div>
          <ol class="steps"><li><span>Pulsa <b>+</b> y registra una operación: activo, compra o venta y cuánto ganaste o perdiste.</span></li>
          <li><span>Agrega la <b>captura</b> del gráfico y una nota de por qué entraste.</span></li>
          <li><span>Con unas cuantas operaciones, mira <b>Diario → Estudio</b>: te dice en qué días, horas y activos ganas o pierdes.</span></li></ol>
          <button class="btn primary block" id="hFirst" style="margin-top:14px">+ Registrar mi primera operación</button></div>`);
  v.querySelectorAll('#hLast .trade[data-id]').forEach(r => r.onclick = () => openTrade(r.dataset.id, refreshCurrent));
  v.querySelector('#hFirst')?.addEventListener('click', newTrade);

  // agenda de hoy
  loadCalendar().then(stc => {
    const box = v.querySelector('#hCal'); if (!box) return;
    const cur = settings().currencies;
    const s = summaryText(stc.events, cur);
    const today = dayKey(new Date());
    const list = stc.events.filter(e => dayKey(e._d) === today && ['High', 'Medium'].includes(e.impact) && cur.includes(e.country)).slice(0, 5);
    const meets = nextMeetings();
    box.innerHTML = `<div class="row" style="margin-bottom:12px"><div class="section-title" style="margin:0">Hoy en la agenda</div><span class="spacer"></span><a href="#calendario" style="font-size:13px">Calendario</a></div>
      ${stc.error && !stc.events.length ? `<div class="notice warn">${esc(stc.error)}</div>` : `<p class="brief" style="margin-top:0">${s.html}</p>`}
      ${list.length ? `<table class="tbl"><tbody>${list.map(e => `<tr><td class="t">${fmtTime(e._d, TZ_CO)}</td><td><i class="dot ${e.impact === 'High' ? 'high' : 'medium'}"></i> <b>${esc(e.country)}</b> <span class="muted">${esc(e.title)}</span></td><td class="n">${e.actual ? esc(e.actual).replace('.', ',') : `<span class="amber">${esc(e.forecast || '–').replace('.', ',')}</span>`}</td></tr>`).join('')}</tbody></table>` : ''}
      <div class="row" style="margin-top:14px">${meets.map(m => `<span class="chip">${m.name} · ${m.days === 0 ? 'hoy' : m.days + ' d'} (${shortDate(m.date)})</span>`).join('')}</div>`;
  });

  // mercados
  drawMacro(v.querySelector('#hMacro'), null);
  loadQuotes().then(q => {
    const box = v.querySelector('#hQuotes'); if (!box) return;
    if (!q) { box.innerHTML = `<div class="notice">Sin cotizaciones por ahora.</div>`; return; }
    const syms = ['^GSPC', '^IXIC', '^DJI', '^GDAXI', '^N225', '^HSI', 'GC=F', 'CL=F', 'DX-Y.NYB', '^TNX', '^VIX', 'BTC-USD'];
    box.innerHTML = syms.filter(s => q.quotes[s]).map(sym => {
      const x = q.quotes[sym];
      return `<a class="qt" href="#mercados" data-sym="${esc(sym)}" style="color:inherit"><div class="k">${QNAMES[sym]}</div><div class="v">${num(x.price, sym === '^TNX' ? 3 : 2)}</div><div class="c ${x.chg >= 0 ? 'up' : 'down'}">${x.chg == null ? '' : (x.chg >= 0 ? '+' : '') + num(x.chg, 2) + '%'}</div><canvas class="mini"></canvas></a>`;
    }).join('');
    box.querySelectorAll('.qt').forEach(el => { const x = q.quotes[el.dataset.sym]; if (x.spark?.length > 1) lineChart(el.querySelector('canvas'), x.spark, { zero: false, fill: false, color: x.chg >= 0 ? '#34d399' : '#f87171' }); });
    const mb = v.querySelector('#hMacro');
    if (mb) drawMacro(mb, q);
  });
}

function drawMacro(box, q) {
  if (!box) return;
  const lines = macroBrief(q || undefined);
  box.innerHTML = `<div class="row" style="margin-bottom:12px"><div class="section-title" style="margin:0">El mundo en 30 segundos</div><span class="spacer"></span><a href="#mercados" style="font-size:13px">Mercados</a></div>
    <div style="display:grid;gap:12px">${lines.map(l => `<p class="brief" style="margin:0;font-size:14.5px">${l}</p>`).join('')}</div>`;
}

function bestDay(trades, month) {
  const by = {};
  trades.filter(t => t.status !== 'open' && (t.date || '').startsWith(month)).forEach(t => { const d = t.date.slice(0, 10); by[d] = (by[d] || 0) + (netPnl(t) || 0); });
  const best = Object.values(by).sort((a, b) => b - a)[0];
  return best ? money(best) : '—';
}

// ---------------------------------------------------------------- ajustes
async function renderSettings(v) {
  const s = settings();
  const trades = await db.all('trades');
  const nImg = trades.reduce((a, t) => a + (t.images || []).length, 0);
  const where = await db.where();
  let datos = '';
  let port = '';
  if (where === 'server') { try { const h = await (await fetch('/api/health', { cache: 'no-store' })).json(); datos = h.datos || ''; port = h.port || ''; } catch {} }
  v.innerHTML = `<div class="page-head"><div><h1 class="page-title">Ajustes</h1></div></div>
    <div class="grid g2">
      <div class="card big">
        <div class="section-title">Diario</div>
        <div class="form" style="grid-template-columns:1fr 1fr">
          <label class="f">Moneda de la cuenta<input id="sCur" value="${esc(s.currency)}"></label>
          <label class="f">Refresco MT5 (segundos)<input id="sPoll" type="number" min="2" value="${s.mt5Poll}"></label>
          <label class="f c4">Setups (separados por coma)<input id="sSetups" value="${esc(s.setups.join(', '))}"></label>
        </div>
        <button class="btn primary" id="sSave" style="margin-top:16px">Guardar</button>
      </div>
      <div class="card big">
        <div class="section-title">Tus datos</div>
        <p class="muted" style="margin-top:0;line-height:1.6">${trades.length} operaciones y ${nImg} capturas. ${where === 'server' ? `Se guardan en este PC${datos ? `, en <code>${esc(datos)}</code>` : ''}, y las ves igual desde el celular en la misma wifi.${port ? ` TradeNote usa el puerto <b>${esc(port)}</b> (lo elige solo entre los que estén libres).` : ''}` : 'Se guardan solo en este navegador. Abre TradeNote desde el acceso directo del escritorio para guardarlas en el PC.'}</p>
        <div class="row">
          <button class="btn" id="bExp">Descargar respaldo</button>
          <button class="btn" id="bCsv">Exportar a Excel (CSV)</button>
          <button class="btn" id="bImp">Restaurar respaldo</button><input type="file" id="fImp" accept=".json" hidden>
        </div>
      </div>
      <div class="card big">
        <div class="section-title">Instalar como app</div>
        <p class="muted" style="margin-top:0;line-height:1.6">PC: en Chrome o Edge pulsa el ícono de instalar en la barra de direcciones. Celular: menú del navegador → “Agregar a la pantalla de inicio”.</p>
        <div class="row"><button class="btn" id="bInstall" ${deferredPrompt ? '' : 'disabled'}>Instalar ahora</button>${isPC() && (await hasServer()) ? '<button class="btn danger" id="bQuit">Cerrar TradeNote en este PC</button>' : ''}</div>
      </div>
    </div>`;
  v.querySelector('#sSave').onclick = () => {
    saveSettings({ currency: v.querySelector('#sCur').value.trim() || 'USD', mt5Poll: +v.querySelector('#sPoll').value || 5, setups: v.querySelector('#sSetups').value.split(',').map(x => x.trim()).filter(Boolean) });
    toast('Ajustes guardados');
  };
  v.querySelector('#bExp').onclick = exportBackup;
  v.querySelector('#bCsv').onclick = exportCSV;
  v.querySelector('#bImp').onclick = () => v.querySelector('#fImp').click();
  v.querySelector('#fImp').onchange = async e => {
    try { const n = await importBackup(e.target.files[0]); toast(`${n} operaciones restauradas`); renderSettings(v); } catch (err) { toast('Error: ' + err.message); }
  };
  v.querySelector('#bQuit')?.addEventListener('click', async () => { await fetch('/api/quit').catch(() => {}); document.body.innerHTML = '<div style="display:grid;place-items:center;height:100vh;color:#8f877c;font-family:Inter,sans-serif">TradeNote se cerró. Ábrelo de nuevo desde el escritorio.</div>'; });
  v.querySelector('#bInstall').onclick = async () => { if (deferredPrompt) { deferredPrompt.prompt(); deferredPrompt = null; } };
}

const isPC = () => ['localhost', '127.0.0.1'].includes(location.hostname);

// ---------------------------------------------------------------- PWA
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; });
if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
navigator.storage?.persist?.();
// al entrar desde el QR (?k=...), limpiar la dirección
if (location.search.includes('k=')) history.replaceState(null, '', location.pathname + (location.hash || '#inicio'));

route();
