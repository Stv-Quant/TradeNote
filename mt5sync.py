"""
TradeNote - sincronizacion de la cuenta MT5 con tu repo privado de datos en GitHub.

Lo usan dos lugares:
  - server.py en tu PC (cada pocos segundos, mientras el PC esta encendido)
  - .github/workflows/mt5-sync.yml en la nube (Windows gratis de GitHub Actions, cada 30 min)

En el repo de datos escribe:
  live/account.json          equidad, balance y posiciones abiertas
  trades/mt5-<posicion>.json  cada operacion cerrada (solo si no existe: nunca pisa tus notas)
"""
import base64
import json
import os
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

API = "https://api.github.com/repos/{repo}/{path}"


class GitHub:
    def __init__(self, repo, token):
        self.repo = repo.strip().strip("/")
        self.token = token.strip()
        self.shas = {}

    def _req(self, method, path, body=None, raw=False):
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(API.format(repo=self.repo, path=path), data=data, method=method, headers={
            "Authorization": "Bearer " + self.token,
            "Accept": "application/vnd.github.raw" if raw else "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "TradeNote",
            "Content-Type": "application/json",
        })
        try:
            with urllib.request.urlopen(req, timeout=25) as r:
                payload = r.read()
                return r.status, (payload if raw else json.loads(payload or b"null"))
        except urllib.error.HTTPError as e:
            try:
                j = json.loads(e.read() or b"{}")
            except Exception:
                j = {}
            return e.code, j

    def check(self):
        st, j = self._req("GET", "")
        if st != 200:
            raise RuntimeError("No pude abrir el repo de datos (%s): %s" % (st, (j or {}).get("message", "")))
        return j

    def list_dir(self, d):
        st, j = self._req("GET", "contents/" + d)
        if st == 200 and isinstance(j, list):
            for x in j:
                self.shas[d + "/" + x["name"]] = x["sha"]
            return {x["name"]: x["sha"] for x in j}
        return {}

    def get_sha(self, path):
        st, j = self._req("GET", "contents/" + path)
        return j.get("sha") if st == 200 and isinstance(j, dict) else None

    def put(self, path, data, msg, create_only=False):
        body = {"message": msg, "content": base64.b64encode(data).decode("ascii")}
        sha = None if create_only else self.shas.get(path)
        if sha:
            body["sha"] = sha
        st, j = self._req("PUT", "contents/" + path, body)
        if st in (409, 422):
            if create_only:
                return False  # ya existe: no se toca
            cur = self.get_sha(path)
            if cur:
                body["sha"] = cur
                st, j = self._req("PUT", "contents/" + path, body)
        if st in (200, 201):
            self.shas[path] = j["content"]["sha"]
            return True
        raise RuntimeError("GitHub %s: %s" % (st, (j or {}).get("message", "")))


def _local_time(iso):
    """Fecha de la operacion en hora local, como la usa el diario (AAAA-MM-DDTHH:MM)."""
    d = datetime.fromisoformat(iso)
    off = os.environ.get("TRADENOTE_UTC_OFFSET")
    if off is not None:
        d = d.astimezone(timezone(timedelta(hours=float(off))))
    else:
        d = d.astimezone()
    return d.strftime("%Y-%m-%dT%H:%M")


def trade_from_history(x):
    """Convierte una operacion cerrada de MT5 al formato del diario."""
    fees = (x.get("commission") or 0) + (x.get("swap") or 0) + (x.get("fee") or 0)
    return {
        "id": "mt5-%s" % x["position"],
        "source": "mt5", "mt5Position": x["position"], "status": "closed",
        "date": _local_time(x["open_time"]), "closeDate": x["close_time"],
        "symbol": x["symbol"], "side": x["side"], "size": str(x["volume"]),
        "entry": str(round(x["open_price"], 5)), "exit": str(round(x["close_price"], 5)),
        "pnl": str(round(x["profit"] + fees, 2)), "fees": "", "feesIncluded": True,
        "origin": x.get("origin", "manual"), "via": x.get("via", ""), "magic": x.get("magic", 0), "ea": x.get("ea", ""),
        "notes": "", "images": [], "tags": [], "mistakes": [], "rating": 0,
        "created": datetime.now(timezone.utc).isoformat(),
    }


def publish_live(gh, account, positions, source):
    snap = {
        "updated": datetime.now(timezone.utc).isoformat(),
        "source": source,
        "account": account,
        "positions": positions,
    }
    gh.put("live/account.json", json.dumps(snap, ensure_ascii=False).encode("utf-8"), "cuenta MT5")
    return snap


def push_trades(gh, history, known):
    """Sube las operaciones cerradas que aun no estan en el diario. Devuelve cuantas nuevas."""
    if known is None:
        known = set(gh.list_dir("trades").keys())
    n = 0
    for x in history:
        t = trade_from_history(x)
        name = t["id"] + ".json"
        if name in known:
            continue
        created = gh.put("trades/" + name, json.dumps(t, ensure_ascii=False).encode("utf-8"),
                         "operacion %s %s" % (t["symbol"], t["origin"]), create_only=True)
        known.add(name)
        n += 1 if created else 0
    return n, known
