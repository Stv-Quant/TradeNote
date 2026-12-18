"""
Sincronizacion en la nube (GitHub Actions, Windows): abre MT5 con tu clave de inversor (solo lectura),
lee la cuenta y las operaciones cerradas y las guarda en tu repo privado de datos.
No imprime datos de la cuenta: los registros de Actions de un repo publico son visibles.
"""
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.environ.setdefault("TRADENOTE_UTC_OFFSET", "-5")

import MetaTrader5 as mt5  # noqa: E402
import server  # noqa: E402
import mt5sync  # noqa: E402


def env(name):
    v = os.environ.get(name, "").strip()
    if not v:
        print("Falta el secreto %s. Revisa Settings > Secrets and variables > Actions." % name)
        sys.exit(0)  # sin configurar: no es un error
    return v


def main():
    login, password, srv = env("MT5_LOGIN"), env("MT5_PASSWORD"), env("MT5_SERVER")
    repo, token = env("DATA_REPO"), env("DATA_TOKEN")
    path = os.environ.get("MT5_PATH") or r"C:\Program Files\MetaTrader 5\terminal64.exe"
    ok = mt5.initialize(path=path, login=int(login), password=password, server=srv, timeout=120000, portable=False)
    if not ok:
        print("MT5 no pudo iniciar sesion. Codigo:", mt5.last_error()[0])
        sys.exit(1)
    try:
        gh = mt5sync.GitHub(repo, token)
        gh.check()
        acc, pos = server.mt5_account(), server.mt5_positions()
        if not acc.get("ok"):
            print("Sin datos de cuenta.")
            sys.exit(1)
        mt5sync.publish_live(gh, acc["account"], pos.get("positions", []), "nube")
        hist = server.mt5_history(int(os.environ.get("MT5_DAYS", "30")))
        n, _ = mt5sync.push_trades(gh, hist.get("trades", []), None)
        print("Listo: cuenta actualizada, %d operaciones nuevas en el diario." % n)
    finally:
        mt5.shutdown()


if __name__ == "__main__":
    main()
