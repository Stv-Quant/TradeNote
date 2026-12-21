#!/usr/bin/env python3
"""
TradeNote - servidor local.

Sirve la PWA en http://localhost:8765 y expone una pequena API:
  /api/health                 estado del servidor y de MT5
  /api/calendar?week=this     calendario economico (feed de ForexFactory, con cache)
  /api/calendar?week=next
  /api/quotes                 indices, bonos, dolar, oro y petroleo (Yahoo Finance, con cache)
  /api/mt5/account            cuenta MT5 (requiere terminal MT5 abierto + paquete MetaTrader5)
  /api/mt5/positions          posiciones abiertas
  /api/mt5/history?days=30    operaciones cerradas agrupadas por posicion

Solo usa la libreria estandar de Python. MT5 es opcional:
  pip install MetaTrader5
"""
import json
import os
import secrets
import socket
import http.cookies
import re
import sys
import time
import threading
import urllib.request
import urllib.parse
from datetime import datetime, timedelta, timezone
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

FROZEN = getattr(sys, "frozen", False)  # True cuando corre como TradeNote.exe (instalador)
# ROOT: archivos de la app (html, js, css). HOME: tus datos y la cache.
ROOT = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
HOME = os.environ.get("TRADENOTE_HOME") or (
    os.path.join(os.environ.get("LOCALAPPDATA") or os.path.expanduser("~"), "TradeNote") if FROZEN else ROOT)
CACHE_DIR = os.path.join(HOME, "cache")
PORT = 8765  # puerto preferido; si esta ocupado por otro programa se elige otro libre (ver pick_port)
PORT_FIXED = os.environ.get("TRADENOTE_PORT")
DATA_DIR = os.path.join(HOME, "datos")
IMG_DIR = os.path.join(DATA_DIR, "capturas")
TRADES_FILE = os.path.join(DATA_DIR, "operaciones.json")
TOKEN = ""


def init_storage():
    """Crea las carpetas locales y la clave del celular (solo al correr el servidor)."""
    global TOKEN
    for d in (CACHE_DIR, DATA_DIR, IMG_DIR):
        os.makedirs(d, exist_ok=True)
    # Clave para entrar desde el celular (red local). En el propio PC no se pide.
    tok_path = os.path.join(DATA_DIR, "clave-celular.txt")
    if not os.path.exists(tok_path):
        with open(tok_path, "w") as f:
            f.write(secrets.token_urlsafe(9))
    with open(tok_path) as f:
        TOKEN = f.read().strip()


UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0 Safari/537.36")

FF_FEEDS = {
    "this": "https://nfs.faireconomy.media/ff_calendar_thisweek.json",
    "next": "https://nfs.faireconomy.media/ff_calendar_nextweek.json",
}
FF_PAGE = "https://www.forexfactory.com/calendar?week={week}"

_lock = threading.Lock()
_mem = {}


def http_get(url, timeout=15):
    req = urllib.request.Request(url, headers={
        "User-Agent": UA,
        "Accept": "text/html,application/json;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
    })
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", errors="replace")


def cached(key, ttl, fn):
    """Cache en memoria + disco. Si falla la descarga devuelve lo ultimo guardado."""
    now = time.time()
    with _lock:
        hit = _mem.get(key)
    if hit and now - hit[0] < ttl:
        return hit[1]
    os.makedirs(CACHE_DIR, exist_ok=True)
    path = os.path.join(CACHE_DIR, key + ".json")
    if not hit and os.path.exists(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                disk = json.load(f)
            if now - disk["t"] < ttl:
                with _lock:
                    _mem[key] = (disk["t"], disk["v"])
                return disk["v"]
            hit = (disk["t"], disk["v"])
        except Exception:
            pass
    try:
        val = fn()
        with _lock:
            _mem[key] = (now, val)
        with open(path, "w", encoding="utf-8") as f:
            json.dump({"t": now, "v": val}, f)
        return val
    except Exception as e:
        if hit:
            v = dict(hit[1]) if isinstance(hit[1], dict) else hit[1]
            if isinstance(v, dict):
                v["stale"] = True
                v["error"] = str(e)
            return v
        raise


# ---------------------------------------------------------------- calendario
def _norm(s):
    return re.sub(r"[^a-z0-9]", "", (s or "").lower())


def _scrape_actuals(week):
    """Intenta leer los resultados (actual) de la pagina de ForexFactory.
    Es 'best effort': si la pagina bloquea la peticion devolvemos {}."""
    html = http_get(FF_PAGE.format(week=week), timeout=20)
    out = {}
    for chunk in html.split('{"id":')[1:]:
        chunk = chunk[:4000]
        m_name = re.search(r'"name":"((?:[^"\\]|\\.)*)"', chunk)
        m_cur = re.search(r'"currency":"(\w+)"', chunk)
        m_act = re.search(r'"actual":"((?:[^"\\]|\\.)*)"', chunk)
        m_dt = re.search(r'"dateline":(\d+)', chunk)
        if not (m_name and m_cur and m_act):
            continue
        actual = m_act.group(1).strip()
        if not actual:
            continue
        name = json.loads('"' + m_name.group(1) + '"')
        key = m_cur.group(1) + "|" + _norm(name)
        out.setdefault(key, []).append({
            "actual": json.loads('"' + actual + '"'),
            "ts": int(m_dt.group(1)) if m_dt else None,
        })
    return out


def get_calendar(week):
    if week not in FF_FEEDS:
        week = "this"
    # El feed publico pide no consultarlo mas de una vez cada ~5 min.
    events = cached("ff_" + week, 15 * 60, lambda: {"events": json.loads(http_get(FF_FEEDS[week]))})
    events = dict(events)
    evs = [dict(e) for e in events.get("events", [])]

    actuals_ok = False
    try:
        acts = cached("ffact_" + week, 5 * 60, lambda: {"a": _scrape_actuals(week)})
        amap = acts.get("a", {})
        actuals_ok = bool(amap)
        for e in evs:
            cands = amap.get(e.get("country", "") + "|" + _norm(e.get("title")), [])
            if not cands:
                continue
            pick = cands[0]
            if len(cands) > 1:
                try:
                    ts = datetime.fromisoformat(e["date"]).timestamp()
                    pick = min(cands, key=lambda c: abs((c["ts"] or 0) - ts))
                except Exception:
                    pass
            e["actual"] = pick["actual"]
    except Exception:
        actuals_ok = False

    return {
        "week": week,
        "source": "ForexFactory (feed publico nfs.faireconomy.media)",
        "fetched": datetime.now(timezone.utc).isoformat(),
        "actuals_auto": actuals_ok,
        "stale": events.get("stale", False),
        "events": evs,
    }


# ---------------------------------------------------------------- cotizaciones
QUOTES = ["^GSPC", "^IXIC", "^DJI", "^VIX", "^STOXX50E", "^GDAXI", "^FTSE", "^N225", "^HSI",
          "000001.SS", "DX-Y.NYB", "^TNX", "GC=F", "CL=F", "EURUSD=X", "JPY=X", "BTC-USD"]
YH = "https://query1.finance.yahoo.com/v8/finance/chart/{s}?range=1d&interval=15m"


def _quote(sym):
    j = json.loads(http_get(YH.format(s=urllib.parse.quote(sym)), timeout=10))
    r = j["chart"]["result"][0]
    m = r["meta"]
    price = m.get("regularMarketPrice")
    prev = m.get("chartPreviousClose") or m.get("previousClose")
    closes = [c for c in (r.get("indicators", {}).get("quote", [{}])[0].get("close") or []) if c is not None]
    return {
        "price": price, "prev": prev,
        "chg": (price / prev - 1) * 100 if price and prev else None,
        "time": m.get("regularMarketTime"),
        "spark": closes[-40:],
    }


def get_quotes():
    def fetch():
        from concurrent.futures import ThreadPoolExecutor
        out = {}
        with ThreadPoolExecutor(8) as ex:
            futs = {s: ex.submit(_quote, s) for s in QUOTES}
            for s, f in futs.items():
                try:
                    out[s] = f.result()
                except Exception:
                    pass
        if not out:
            raise RuntimeError("sin cotizaciones")
        return {"quotes": out, "source": "Yahoo Finance (con retraso)"}
    return cached("quotes", 90, fetch)


# ---------------------------------------------------------------- MT5
MT5_IMPORT_ERR = ""
try:
    import MetaTrader5 as mt5  # type: ignore
    MT5_PKG = True
except Exception as _e:
    mt5 = None
    MT5_PKG = False
    MT5_IMPORT_ERR = "%s: %s" % (type(_e).__name__, _e)

_mt5_lock = threading.RLock()


def _mt5_terminals():
    """Rutas de terminal64.exe: primero los MT5 abiertos ahora, luego los instalados en Program Files."""
    found = []
    if os.name == "nt":
        import subprocess
        try:
            out = subprocess.run(
                ["powershell", "-NoProfile", "-Command",
                 "Get-Process terminal64 -ErrorAction SilentlyContinue | ForEach-Object { $_.Path }"],
                capture_output=True, text=True, timeout=8, creationflags=0x08000000)
            found += [x.strip() for x in out.stdout.splitlines() if x.strip()]
        except Exception:
            pass
        import glob
        for base in (os.environ.get("ProgramFiles", r"C:\Program Files"), os.environ.get("ProgramFiles(x86)", ""),
                     os.path.join(os.environ.get("APPDATA", ""), "MetaQuotes")):
            if base:
                found += glob.glob(os.path.join(base, "*", "terminal64.exe"))
    return list(dict.fromkeys(found))


_mt5_state = {"path": None, "next_try": 0}


def mt5_ready():
    if not MT5_PKG:
        return False, "No se pudo cargar el conector de MT5 (%s). Reinstala TradeNote con el instalador nuevo." % MT5_IMPORT_ERR
    with _mt5_lock:
        if mt5.terminal_info() is not None and mt5.account_info() is not None:
            return True, ""
        if time.time() < _mt5_state["next_try"]:
            return False, _mt5_state.get("msg", "Buscando MetaTrader 5...")
        tries = [os.environ.get("MT5_PATH") or _mt5_state["path"]] + [None] + _mt5_terminals()
        err = None
        for path in dict.fromkeys(tries):
            if path is False:
                continue
            try:
                mt5.shutdown()
            except Exception:
                pass
            ok = mt5.initialize(path) if path else mt5.initialize()
            if ok and mt5.account_info() is not None:
                _mt5_state["path"] = path
                return True, ""
            err = mt5.last_error()
        code = err[0] if err else 0
        if code in (-10003, -10005):
            msg = ("MetaTrader 5 esta abierto pero no deja conectarse. Si abriste MT5 'como administrador', "
                   "abrelo normal (o abre TradeNote tambien como administrador).")
        elif code == -6:
            msg = "MetaTrader 5 no tiene una cuenta conectada. Inicia sesion en tu cuenta dentro de MT5."
        else:
            msg = "No encuentro MetaTrader 5 abierto. Abrelo e inicia sesion en tu cuenta (error %s)." % (err,)
        _mt5_state.update(next_try=time.time() + 6, msg=msg)
        return False, msg


_offset = {"h": None}


def _srv_offset():
    """MT5 entrega las horas en la hora del servidor del broker. Calcula su diferencia con UTC
    usando un tick reciente; si el mercado esta cerrado usa el ultimo valor guardado."""
    path = os.path.join(DATA_DIR, "mt5-offset.txt")
    try:
        syms = [p.symbol for p in (mt5.positions_get() or [])] + ["EURUSD", "XAUUSD", "BTCUSD"]
        for sym in syms:
            t = mt5.symbol_info_tick(sym)
            if not t or not t.time:
                continue
            diff = t.time - time.time()
            h = round(diff / 3600)
            if abs(h) <= 14 and abs(diff - h * 3600) < 300:
                _offset["h"] = h
                with open(path, "w") as f:
                    f.write(str(h))
                return h
    except Exception:
        pass
    if _offset["h"] is None:
        try:
            with open(path) as f:
                _offset["h"] = int(f.read().strip())
        except Exception:
            _offset["h"] = int(os.environ.get("MT5_TZ_OFFSET", "0"))
    return _offset["h"]


def _ts(sec):
    return datetime.fromtimestamp(sec - (_offset["h"] or 0) * 3600, tz=timezone.utc).isoformat()


VIA = {0: "PC", 1: "móvil", 2: "web", 3: "EA"}


def _origin(reason, magic, comment=""):
    """Bot si la abrio un Asesor Experto (reason 3) o tiene numero magico; si no, manual."""
    bot = reason == 3 or bool(magic)
    return {"origin": "bot" if bot else "manual", "via": VIA.get(reason, "otro"),
            "magic": magic or 0, "ea": (comment or "") if bot else ""}


def mt5_account():
    ok, msg = mt5_ready()
    if not ok:
        return {"ok": False, "error": msg}
    a = mt5.account_info()
    if a is None:
        return {"ok": False, "error": "Terminal abierto pero sin cuenta conectada"}
    a = a._asdict()
    keep = ["login", "name", "server", "currency", "leverage", "balance", "equity",
            "margin", "margin_free", "margin_level", "profit", "company", "trade_mode"]
    return {"ok": True, "account": {k: a.get(k) for k in keep}}


def mt5_positions():
    ok, msg = mt5_ready()
    if not ok:
        return {"ok": False, "error": msg}
    _srv_offset()
    pos = mt5.positions_get() or []
    out = []
    for p in pos:
        d = p._asdict()
        out.append({
            "ticket": d["ticket"], "symbol": d["symbol"],
            "side": "buy" if d["type"] == 0 else "sell",
            "volume": d["volume"], "price_open": d["price_open"],
            "price_current": d["price_current"], "sl": d["sl"], "tp": d["tp"],
            "profit": d["profit"], "swap": d["swap"], "time": _ts(d["time"]),
            "comment": d.get("comment", ""),
            **_origin(d.get("reason", 0), d.get("magic", 0), d.get("comment", "")),
        })
    return {"ok": True, "positions": out}


def mt5_history(days):
    ok, msg = mt5_ready()
    if not ok:
        return {"ok": False, "error": msg}
    _srv_offset()
    to = datetime.now() + timedelta(days=2)
    frm = datetime.now() - timedelta(days=days)
    deals = mt5.history_deals_get(frm, to) or []
    by_pos = {}
    for d in deals:
        d = d._asdict()
        if d["type"] not in (0, 1):  # solo compras/ventas (ignora depositos, etc.)
            continue
        by_pos.setdefault(d["position_id"], []).append(d)
    trades = []
    for pid, ds in by_pos.items():
        ds.sort(key=lambda x: x["time"])
        ins = [d for d in ds if d["entry"] == 0]
        outs = [d for d in ds if d["entry"] in (1, 3)]
        if not ins or not outs:
            continue
        first = ins[0]
        vol_in = sum(d["volume"] for d in ins) or first["volume"]
        vol_out = sum(d["volume"] for d in outs) or 1
        trades.append({
            "position": pid,
            "symbol": first["symbol"],
            "side": "buy" if first["type"] == 0 else "sell",
            "volume": vol_in,
            "open_time": _ts(first["time"]),
            "open_price": sum(d["price"] * d["volume"] for d in ins) / vol_in,
            "close_time": _ts(outs[-1]["time"]),
            "close_price": sum(d["price"] * d["volume"] for d in outs) / vol_out,
            "profit": round(sum(d["profit"] for d in ds), 2),
            "commission": round(sum(d["commission"] for d in ds), 2),
            "swap": round(sum(d["swap"] for d in ds), 2),
            "fee": round(sum(d.get("fee", 0) for d in ds), 2),
            "comment": first.get("comment", ""),
            **_origin(first.get("reason", 0), first.get("magic", 0), first.get("comment", "")),
        })
    trades.sort(key=lambda t: t["close_time"], reverse=True)
    return {"ok": True, "trades": trades}


# ---------------------------------------------------------------- diario compartido (PC + celular)
_store_lock = threading.Lock()
SAFE_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def _load_trades():
    try:
        with open(TRADES_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def _save_trades(d):
    tmp = TRADES_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False)
    os.replace(tmp, TRADES_FILE)


def lan_addresses():
    ips = set()
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        ips.add(s.getsockname()[0])
        s.close()
    except Exception:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ips.add(info[4][0])
    except Exception:
        pass
    ips = [ip for ip in ips if not ip.startswith("127.")]
    # primero la red de casa, luego Tailscale (100.x)
    ips.sort(key=lambda ip: (ip.startswith("100."), ip))
    return ips


# ---------------------------------------------------------------- puente MT5 -> diario
# Cada 20 s (solo si MT5 esta abierto): pasa las operaciones cerradas al diario local. Todo queda en el PC.
import mt5sync  # noqa: E402

BRIDGE = {"last_trades": None, "error": "", "new": 0}


def _ensure_local_trades(history):
    n = 0
    with _store_lock:
        d = _load_trades()
        for x in history:
            t = mt5sync.trade_from_history(x)
            if t["id"] not in d:
                d[t["id"]] = t
                n += 1
            elif "origin" not in d[t["id"]]:
                d[t["id"]].update({k: t[k] for k in ("origin", "via", "magic", "ea")})
                n += 1
        if n:
            _save_trades(d)
    return n


def bridge_loop():
    last_hist_t, first = 0, True
    while True:
        try:
            ok, _ = mt5_ready() if MT5_PKG else (False, "")
            if ok and time.time() - last_hist_t > 60:
                with _mt5_lock:
                    hist = mt5_history(90 if first else 7)
                if hist.get("ok"):
                    last_hist_t, first = time.time(), False
                    BRIDGE["new"] += _ensure_local_trades(hist["trades"])
                    BRIDGE["last_trades"] = datetime.now(timezone.utc).isoformat()
            BRIDGE["error"] = ""
        except Exception as e:
            BRIDGE["error"] = str(e)
        time.sleep(20)


# ---------------------------------------------------------------- HTTP
class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def log_message(self, fmt, *args):
        if "/api/" in (args[0] if args else ""):
            return
        sys.stderr.write("  %s\n" % (fmt % args))

    def end_headers(self):
        if getattr(self, "_set_cookie", False):
            self.send_header("Set-Cookie", "tn_k=%s; Path=/; Max-Age=31536000; SameSite=Lax" % TOKEN)
            self._set_cookie = False
        if self.path.split("?")[0].endswith(("sw.js", ".webmanifest", "index.html", "/", ".js", ".css")):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _is_local(self):
        return self.client_address[0] in ("127.0.0.1", "::1", "::ffff:127.0.0.1")

    def _authorized(self):
        if self._is_local():
            return True
        q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
        if q.get("k", [""])[0] == TOKEN:
            self._set_cookie = True
            return True
        c = http.cookies.SimpleCookie(self.headers.get("Cookie", ""))
        return "tn_k" in c and c["tn_k"].value == TOKEN

    def _deny(self):
        body = ("<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'>"
                "<body style='background:#0c0b0a;color:#f4efe8;font-family:sans-serif;padding:40px;line-height:1.6'>"
                "<h2>TradeNote</h2><p>Para entrar desde el celular, escanea el código QR que aparece en la app del PC "
                "(pestaña Cuenta &rarr; Usar en el celular).</p>").encode("utf-8")
        self.send_response(403)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _body(self):
        n = int(self.headers.get("Content-Length", "0") or 0)
        if n > 30 * 1024 * 1024:
            raise ValueError("archivo demasiado grande")
        return self.rfile.read(n) if n else b""

    def _json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        q = urllib.parse.parse_qs(u.query)
        p = u.path
        if not self._authorized():
            return self._deny()
        if not p.startswith("/api/"):
            if p.startswith(("/cache/", "/datos/")) or p.endswith((".py", ".bat")):
                self.send_error(404)
                return
            return super().do_GET()
        try:
            if p == "/api/health":
                ok, msg = mt5_ready() if MT5_PKG else (False, "Falta: pip install MetaTrader5")
                return self._json({"ok": True, "app": "tradenote", "port": PORT, "mt5": ok, "mt5_msg": msg, "mt5_pkg": MT5_PKG,
                                   "datos": DATA_DIR if self._is_local() else ""})
            if p == "/api/calendar":
                return self._json(get_calendar(q.get("week", ["this"])[0]))
            if p == "/api/quit":
                if not self._is_local():
                    return self._json({"error": "solo desde el PC"}, 403)
                threading.Timer(0.5, lambda: SRV and SRV.shutdown()).start()
                return self._json({"ok": True})
            if p == "/api/lan":
                if not self._is_local():
                    return self._json({"error": "solo desde el PC"}, 403)
                return self._json({"ips": lan_addresses(), "port": PORT, "token": TOKEN})
            if p == "/api/store/trades":
                with _store_lock:
                    return self._json({"trades": list(_load_trades().values())})
            if p.startswith("/api/store/images/"):
                iid = p.rsplit("/", 1)[1]
                path = os.path.join(IMG_DIR, iid)
                if not SAFE_ID.match(iid) or not os.path.exists(path):
                    return self._json({"error": "no existe"}, 404)
                with open(path, "rb") as f:
                    data = f.read()
                ctype = "image/webp"
                if os.path.exists(path + ".type"):
                    with open(path + ".type") as f:
                        ctype = f.read().strip() or ctype
                self.send_response(200)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Length", str(len(data)))
                self.send_header("Cache-Control", "private, max-age=31536000, immutable")
                self.end_headers()
                self.wfile.write(data)
                return
            if p == "/api/quotes":
                return self._json(get_quotes())
            if p.startswith("/api/mt5/"):
                with _mt5_lock:
                    if p == "/api/mt5/account":
                        res = mt5_account()
                    elif p == "/api/mt5/positions":
                        res = mt5_positions()
                    elif p == "/api/mt5/history":
                        days = max(1, min(365, int(q.get("days", ["30"])[0])))
                        res = mt5_history(days)
                    else:
                        res = {"error": "ruta desconocida"}
                return self._json(res)
            return self._json({"error": "ruta desconocida"}, 404)
        except Exception as e:
            return self._json({"ok": False, "error": str(e)}, 502)


def _store_write(handler, method):
    if not handler._authorized():
        return handler._deny()
    p = urllib.parse.urlparse(handler.path).path
    try:
        kind, iid = p[len("/api/store/"):].split("/", 1)
    except ValueError:
        return handler._json({"error": "ruta"}, 404)
    if not SAFE_ID.match(iid) or kind not in ("trades", "images"):
        return handler._json({"error": "id no valido"}, 400)
    try:
        if kind == "trades":
            with _store_lock:
                d = _load_trades()
                if method == "PUT":
                    obj = json.loads(handler._body().decode("utf-8"))
                    obj["id"] = iid
                    d[iid] = obj
                else:
                    d.pop(iid, None)
                _save_trades(d)
        else:
            path = os.path.join(IMG_DIR, iid)
            if method == "PUT":
                with open(path, "wb") as f:
                    f.write(handler._body())
                with open(path + ".type", "w") as f:
                    f.write(handler.headers.get("Content-Type", "image/webp"))
            else:
                for x in (path, path + ".type"):
                    if os.path.exists(x):
                        os.remove(x)
        return handler._json({"ok": True})
    except Exception as e:
        return handler._json({"ok": False, "error": str(e)}, 500)


Handler.do_PUT = lambda self: _store_write(self, "PUT")
Handler.do_DELETE = lambda self: _store_write(self, "DELETE")


SRV = None


class ExclusiveServer(ThreadingHTTPServer):
    """No comparte el puerto con otro programa. En Windows SO_REUSEADDR dejaria a dos programas
    usar el mismo puerto, asi que alli se usa SO_EXCLUSIVEADDRUSE."""
    allow_reuse_address = os.name != "nt"

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def _probe(port):
    """'tradenote' si ahi ya corre TradeNote, 'busy' si lo usa otro programa, 'free' si nadie escucha."""
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=0.6):
            pass
    except OSError:
        return "free"
    try:
        with urllib.request.urlopen("http://127.0.0.1:%d/api/health" % port, timeout=1.5) as r:
            if json.loads(r.read(4096) or b"{}").get("app") == "tradenote":
                return "tradenote"
    except Exception:
        pass
    return "busy"


def pick_port():
    """Devuelve (servidor, puerto). Si TradeNote ya estaba abierto devuelve (None, su puerto).
    Prueba el ultimo puerto usado (asi el celular y tus ajustes no cambian), luego 8765-8799
    y, si todos estan ocupados, uno libre que asigne Windows."""
    saved_path = os.path.join(DATA_DIR, "puerto.txt")
    saved = None
    try:
        with open(saved_path) as f:
            saved = int(f.read().strip())
    except Exception:
        pass
    if PORT_FIXED:
        cands = [int(PORT_FIXED)]
    else:
        cands = [p for p in [saved, 8765] if p] + list(range(8766, 8800))
        cands = list(dict.fromkeys(cands))
    busy = []
    for p in cands:
        st = _probe(p)
        if st == "tradenote":
            return None, p
        if st == "busy":
            busy.append(p)
            continue
        srv = None
        # el puerto de la vez pasada puede tardar unos segundos en liberarse al reabrir: se espera un poco
        for intento in range(4 if p == saved else 1):
            try:
                srv = ExclusiveServer(("0.0.0.0", p), Handler)
                break
            except OSError:
                time.sleep(1)
        if srv is None:
            busy.append(p)
            continue
        if busy:
            print("  Puertos ocupados por otros programas: %s" % ", ".join(map(str, busy)))
        with open(saved_path, "w") as f:
            f.write(str(p))
        return srv, p
    if PORT_FIXED:
        raise SystemExit("El puerto %s esta ocupado por otro programa." % PORT_FIXED)
    srv = ExclusiveServer(("0.0.0.0", 0), Handler)
    p = srv.server_address[1]
    with open(saved_path, "w") as f:
        f.write(str(p))
    return srv, p


def main():
    global SRV, PORT
    init_storage()
    if sys.stdout is None or sys.stderr is None:  # TradeNote.exe sin ventana: los mensajes van a un registro
        log = open(os.path.join(HOME, "tradenote.log"), "a", encoding="utf-8", buffering=1)
        sys.stdout = sys.stdout or log
        sys.stderr = sys.stderr or log
    abrir = FROZEN or "--abrir" in sys.argv
    srv, PORT = pick_port()
    url = "http://localhost:%d" % PORT
    if srv is None:  # ya estaba abierto: solo mostrar la app
        print("  TradeNote ya estaba abierto en %s" % url)
        if abrir:
            import webbrowser
            webbrowser.open(url)
        return
    SRV = srv
    if abrir:
        import webbrowser
        threading.Timer(1.0, lambda: webbrowser.open(url)).start()
    threading.Thread(target=bridge_loop, daemon=True).start()
    print("")
    print("  TradeNote listo  ->  %s" % url)
    for ip in lan_addresses()[:2]:
        print("  Celular (misma wifi): http://%s:%d/?k=%s" % (ip, PORT, TOKEN))
    print("  MT5: %s" % ("paquete instalado" if MT5_PKG else "no instalado (opcional: pip install MetaTrader5)"))
    print("  Deja esta ventana abierta mientras usas la app. Ctrl+C para cerrar.")
    print("")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()


if __name__ == "__main__":
    main()
