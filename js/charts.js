// Gráficas del diario: curva de resultados con ejes y detalle al pasar el dedo, y barras de estudio.
import { esc, money, num, fmtDate } from './util.js';

const C = { up: '#34d399', down: '#f87171', grid: 'rgba(255,255,255,.06)', axis: '#8f877c', zero: 'rgba(255,255,255,.22)', amber: '#f6b73c' };

// eje de montos: 1.250 -> $1,3k
export function moneyShort(v) {
  const a = Math.abs(v), s = v < 0 ? '-' : '';
  if (a >= 1e6) return `${s}$${num(a / 1e6, 1)}M`;
  if (a >= 1e3) return `${s}$${num(a / 1e3, a >= 1e4 ? 0 : 1)}k`;
  return `${s}$${num(a, 0)}`;
}
function niceTicks(min, max, n = 5) {
  const span = max - min || 1;
  const raw = span / (n - 1);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) || 10 * mag;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const out = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(+v.toFixed(10));
  return out;
}

/**
 * Curva de resultados.
 * pts: [{ v: acumulado, p: resultado de la operación, t: Date, label: 'XAUUSD COMPRA' }] en orden.
 * Empieza en 0 antes de la primera operación.
 */
export function equityChart(box, pts, { height } = {}) {
  if (!box) return;
  if (pts.length < 2) { box.innerHTML = `<div class="chart-empty">Registra al menos 2 operaciones cerradas para ver tu curva.</div>`; return; }
  const W = Math.max(280, box.clientWidth || 600);
  const H = height || (W < 500 ? 230 : 290);
  const m = { l: W < 500 ? 46 : 58, r: 14, t: 16, b: 30 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const data = [{ v: 0, p: 0, t: pts[0].t, label: 'Inicio' }, ...pts];
  const vals = data.map(d => d.v);
  const ticks = niceTicks(Math.min(0, ...vals), Math.max(0, ...vals));
  const y0 = ticks[0], y1 = ticks.at(-1);
  const X = i => m.l + (i / (data.length - 1)) * iw;
  const Y = v => m.t + (1 - (v - y0) / (y1 - y0)) * ih;
  const zy = Y(0);

  // pico y peor caída
  let peak = 0, peakI = 0, dd = 0, ddI = 0, ddPeakI = 0, runPeakI = 0, runPeak = 0;
  data.forEach((d, i) => {
    if (d.v > runPeak) { runPeak = d.v; runPeakI = i; }
    if (d.v - runPeak < dd) { dd = d.v - runPeak; ddI = i; ddPeakI = runPeakI; }
    if (d.v > peak) { peak = d.v; peakI = i; }
  });

  const line = data.map((d, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(d.v).toFixed(1)}`).join('');
  const area = `${line}L${X(data.length - 1).toFixed(1)},${zy.toFixed(1)}L${X(0).toFixed(1)},${zy.toFixed(1)}Z`;
  const id = 'eq' + Math.random().toString(36).slice(2, 7);

  // fechas en el eje X (hasta 5, sin repetir día)
  const nx = W < 500 ? 3 : 5;
  const xt = [];
  for (let k = 0; k < nx; k++) {
    const i = Math.round(1 + (k / (nx - 1)) * (data.length - 2));
    const lbl = fmtDate(data[i].t, { day: 'numeric', month: 'short' });
    if (!xt.some(x => x.i === i || x.s === lbl)) xt.push({ i, s: fmtDate(data[i].t, { day: 'numeric', month: 'short' }) });
  }
  const svg = `
  <svg class="eqsvg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Curva de resultados">
    <defs>
      <clipPath id="${id}a"><rect x="0" y="0" width="${W}" height="${zy}"/></clipPath>
      <clipPath id="${id}b"><rect x="0" y="${zy}" width="${W}" height="${H - zy}"/></clipPath>
      <linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.up}" stop-opacity=".32"/><stop offset="1" stop-color="${C.up}" stop-opacity=".02"/></linearGradient>
      <linearGradient id="${id}r" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${C.down}" stop-opacity=".32"/><stop offset="1" stop-color="${C.down}" stop-opacity=".02"/></linearGradient>
    </defs>
    ${ticks.map(t => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(t)}" y2="${Y(t)}" stroke="${t === 0 ? C.zero : C.grid}" ${t === 0 ? 'stroke-dasharray="4 4"' : ''}/>
      <text x="${m.l - 8}" y="${Y(t) + 4}" text-anchor="end" class="ax">${moneyShort(t)}</text>`).join('')}
    ${xt.map(x => `<text x="${X(x.i)}" y="${H - 8}" text-anchor="${x.i === 1 ? 'start' : x.i === data.length - 1 ? 'end' : 'middle'}" class="ax">${esc(x.s)}</text>`).join('')}
    ${dd < 0 ? `<rect x="${X(ddPeakI)}" y="${m.t}" width="${Math.max(2, X(ddI) - X(ddPeakI))}" height="${ih}" fill="rgba(248,113,113,.05)"/>` : ''}
    <path d="${area}" fill="url(#${id}g)" clip-path="url(#${id}a)"/>
    <path d="${area}" fill="url(#${id}r)" clip-path="url(#${id}b)"/>
    <path d="${line}" fill="none" stroke="${C.up}" stroke-width="2" stroke-linejoin="round" clip-path="url(#${id}a)"/>
    <path d="${line}" fill="none" stroke="${C.down}" stroke-width="2" stroke-linejoin="round" clip-path="url(#${id}b)"/>
    ${peak > 0 ? mark(X(peakI), Y(peak), 'Máx ' + moneyShort(peak), C.up, W, 'up') : ''}
    ${dd < 0 ? mark(X(ddI), Y(data[ddI].v), 'Caída ' + moneyShort(dd), C.down, W, 'down') : ''}
    <circle cx="${X(data.length - 1)}" cy="${Y(data.at(-1).v)}" r="4.5" fill="${data.at(-1).v >= 0 ? C.up : C.down}" stroke="#151312" stroke-width="2"/>
    <g class="hov" style="display:none"><line y1="${m.t}" y2="${m.t + ih}" stroke="rgba(255,255,255,.25)"/><circle r="5" stroke="#151312" stroke-width="2"/></g>
    <rect class="hit" x="${m.l}" y="0" width="${iw}" height="${H}" fill="transparent"/>
  </svg>
  <div class="ctip" style="display:none"></div>`;
  box.innerHTML = svg;
  box.classList.add('chartbox');

  const s = box.querySelector('svg'), hov = s.querySelector('.hov'), tip = box.querySelector('.ctip');
  const move = e => {
    const r = s.getBoundingClientRect();
    const px = ((e.touches ? e.touches[0].clientX : e.clientX) - r.left) * (W / r.width);
    const i = Math.max(1, Math.min(data.length - 1, Math.round(((px - m.l) / iw) * (data.length - 1))));
    const d = data[i];
    hov.style.display = '';
    hov.querySelector('line').setAttribute('x1', X(i)); hov.querySelector('line').setAttribute('x2', X(i));
    const c = hov.querySelector('circle'); c.setAttribute('cx', X(i)); c.setAttribute('cy', Y(d.v)); c.setAttribute('fill', d.v >= 0 ? C.up : C.down);
    tip.style.display = '';
    tip.innerHTML = `<div class="tt">#${i} · ${esc(fmtDate(d.t, { weekday: 'short', day: 'numeric', month: 'short' }))}</div>
      <div><b>${esc(d.label)}</b> <span class="${d.p >= 0 ? 'up' : 'down'}">${money(d.p)}</span></div>
      <div class="dim">Acumulado <b class="${d.v >= 0 ? 'up' : 'down'}">${money(d.v)}</b></div>`;
    const left = (X(i) / W) * r.width;
    tip.style.left = Math.min(Math.max(left, 90), r.width - 90) + 'px';
    tip.style.top = Math.max(0, (Y(d.v) / H) * r.height - 76) + 'px';
  };
  const out = () => { hov.style.display = 'none'; tip.style.display = 'none'; };
  const hit = s.querySelector('.hit');
  hit.addEventListener('mousemove', move); hit.addEventListener('mouseleave', out);
  hit.addEventListener('touchstart', move, { passive: true }); hit.addEventListener('touchmove', move, { passive: true });
  hit.addEventListener('touchend', () => setTimeout(out, 1800));
}
function mark(x, y, txt, color, W, dir) {
  const ty = dir === 'up' ? y - 10 : y + 18;
  const anchor = x > W - 90 ? 'end' : x < 90 ? 'start' : 'middle';
  return `<circle cx="${x}" cy="${y}" r="3.5" fill="${color}"/><text x="${x}" y="${ty}" text-anchor="${anchor}" class="mk">${esc(txt)}</text>`;
}

/**
 * Barras divergentes (ganancia a la derecha, pérdida a la izquierda) para el estudio.
 * rows: [{ label, v, n, win }]
 */
export function barsHTML(rows, { empty = 'Sin datos' } = {}) {
  if (!rows.length) return `<div class="chart-empty">${empty}</div>`;
  const max = Math.max(...rows.map(r => Math.abs(r.v)), 1);
  const hasNeg = rows.some(r => r.v < 0);
  return `<div class="bars ${hasNeg ? 'div' : ''}">${rows.map(r => {
    const w = (Math.abs(r.v) / max) * (hasNeg ? 50 : 100);
    const pos = r.v >= 0;
    const style = hasNeg ? (pos ? `left:50%;width:${w}%` : `left:${50 - w}%;width:${w}%`) : `left:0;width:${w}%`;
    return `<div class="bar-row" title="${esc(r.label)}: ${money(r.v)} en ${r.n} operaciones · ${r.win === null ? '' : num(r.win, 0) + '% ganadoras'}">
      <span class="bl">${esc(r.label)}</span>
      <span class="bt">${hasNeg ? '<i class="mid"></i>' : ''}<i class="bf ${pos ? 'up' : 'down'}" style="${style}"></i></span>
      <span class="bv ${pos ? 'up' : 'down'}">${moneyShort(r.v)}</span>
      <span class="bn">${r.n} · ${r.win === null ? '–' : num(r.win, 0) + '%'}</span></div>`;
  }).join('')}</div>`;
}

/**
 * Resultado por día: barras verdes/rojas con eje de montos y fechas.
 * days: [{ d: 'YYYY-MM-DD', v: resultado del día, n: operaciones }] en orden.
 */
export function dailyChart(box, days, { height } = {}) {
  if (!box) return;
  if (!days.length) { box.innerHTML = `<div class="chart-empty">Aún no hay días con operaciones cerradas.</div>`; return; }
  const W = Math.max(280, box.clientWidth || 600);
  const H = height || (W < 500 ? 230 : 290);
  const m = { l: W < 500 ? 46 : 58, r: 10, t: 16, b: 30 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const ticks = niceTicks(Math.min(0, ...days.map(d => d.v)), Math.max(0, ...days.map(d => d.v)));
  const y0 = ticks[0], y1 = ticks.at(-1);
  const Y = v => m.t + (1 - (v - y0) / (y1 - y0)) * ih;
  const slot = iw / days.length, bw = Math.max(3, Math.min(34, slot * 0.68));
  const X = i => m.l + slot * i + slot / 2;
  const date = d => new Date(d + 'T12:00:00');
  const every = Math.max(1, Math.ceil(days.length / (W < 500 ? 5 : 9)));
  const r = Math.min(4, bw / 2);
  const bar = (i, d) => {
    const top = Y(Math.max(0, d.v)), bot = Y(Math.min(0, d.v)), h = Math.max(1.5, bot - top), x = X(i) - bw / 2;
    // esquina redondeada solo en el extremo del dato
    return d.v >= 0
      ? `<path d="M${x},${top + h}V${top + r}q0,-${r} ${r},-${r}h${bw - 2 * r}q${r},0 ${r},${r}V${top + h}Z" fill="${C.up}"/>`
      : `<path d="M${x},${top}V${top + h - r}q0,${r} ${r},${r}h${bw - 2 * r}q${r},0 ${r},-${r}V${top}Z" fill="${C.down}"/>`;
  };
  box.innerHTML = `
  <svg class="eqsvg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Resultado por día">
    ${ticks.map(t => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(t)}" y2="${Y(t)}" stroke="${t === 0 ? C.zero : C.grid}"/>
      <text x="${m.l - 8}" y="${Y(t) + 4}" text-anchor="end" class="ax">${moneyShort(t)}</text>`).join('')}
    ${days.map((d, i) => bar(i, d)).join('')}
    ${days.map((d, i) => (i % every === 0 ? `<text x="${X(i)}" y="${H - 8}" text-anchor="middle" class="ax">${esc(fmtDate(date(d.d), { day: 'numeric', month: 'short' }))}</text>` : '')).join('')}
    <rect class="hl" y="${m.t}" height="${ih}" width="${slot}" fill="rgba(255,255,255,.05)" style="display:none"/>
    ${days.map((d, i) => `<rect class="hitb" data-i="${i}" x="${m.l + slot * i}" y="0" width="${slot}" height="${H}" fill="transparent"/>`).join('')}
  </svg><div class="ctip" style="display:none"></div>`;
  box.classList.add('chartbox');
  const s = box.querySelector('svg'), tip = box.querySelector('.ctip'), hl = s.querySelector('.hl');
  const show = el => {
    const i = +el.dataset.i, d = days[i], rr = s.getBoundingClientRect();
    hl.style.display = ''; hl.setAttribute('x', m.l + slot * i);
    tip.style.display = '';
    tip.innerHTML = `<div class="tt">${esc(fmtDate(date(d.d), { weekday: 'long', day: 'numeric', month: 'short' }))}</div>
      <div><b class="${d.v >= 0 ? 'up' : 'down'}">${money(d.v)}</b> <span class="dim">· ${d.n} ${d.n === 1 ? 'operación' : 'operaciones'}</span></div>`;
    tip.style.left = Math.min(Math.max((X(i) / W) * rr.width, 90), rr.width - 90) + 'px';
    tip.style.top = Math.max(0, (Y(Math.max(0, d.v)) / H) * rr.height - 62) + 'px';
  };
  const hide = () => { hl.style.display = 'none'; tip.style.display = 'none'; };
  s.querySelectorAll('.hitb').forEach(el => { el.addEventListener('mouseenter', () => show(el)); el.addEventListener('touchstart', () => show(el), { passive: true }); });
  s.addEventListener('mouseleave', hide);
}
