"""TradeNote - convierte las operaciones cerradas de MT5 al formato del diario (todo local)."""
import os
from datetime import datetime, timedelta, timezone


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
