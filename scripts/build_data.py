"""Genera data/calendar.json y data/quotes.json para la version publicada en GitHub Pages."""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import server  # noqa: E402

out = os.path.join(sys.argv[1] if len(sys.argv) > 1 else ROOT, "data")
os.makedirs(out, exist_ok=True)

events, meta = [], {}
for week in ("this", "next"):
    try:
        c = server.get_calendar(week)
        events += c["events"]
        if week == "this":
            meta = {k: c[k] for k in ("fetched", "actuals_auto", "source")}
    except Exception as e:
        print("calendario", week, "fallo:", e)
if events:
    with open(os.path.join(out, "calendar.json"), "w", encoding="utf-8") as f:
        json.dump(dict(meta, events=events), f, ensure_ascii=False)
else:
    print("calendario vacio: se conserva la copia anterior")

try:
    q = server.get_quotes()
    with open(os.path.join(out, "quotes.json"), "w", encoding="utf-8") as f:
        json.dump(q, f, ensure_ascii=False)
except Exception as e:
    print("cotizaciones fallo:", e)
print("eventos:", len(events))
