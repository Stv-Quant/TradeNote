# TradeNote

Diario de trading con capturas, tu cuenta MT5, calendario económico con predicciones y consecuencias por activo,
y lo que mueve a las bolsas de Nueva York, Europa y Asia.

**App publicada:** https://stv-quant.github.io/TradeNote/ (ábrela en el celular y “Agregar a la pantalla de inicio”).

## Cómo se guardan tus datos (gratis)
Tu diario y tu cuenta viven en un repositorio **privado** tuyo de GitHub (por ejemplo `TradeNote-datos`).
Este repositorio (la app) es público, pero **no contiene ningún dato tuyo**.

1. **Ajustes → Sincronización**: crea el repo privado y un token (solo ese repo, *Contents: Read and write*) con los enlaces que aparecen, y pégalos.
2. Escanea el **QR** que aparece con el celular: abre la app ya conectada.

## Cuenta MT5 sin PC (nube, experimental)
La app MT5 del celular no deja que otras apps lean la cuenta. Para no depender del PC, GitHub Actions
(gratis en repos públicos) abre MetaTrader 5 en un Windows de la nube cada ~30 min, entra con tu
contraseña de **inversor** (solo lectura: no puede operar) y guarda equidad, posiciones y operaciones
cerradas en tu repo privado.

Agrega en *Settings → Secrets and variables → Actions* de este repositorio:

| Secreto | Valor |
|---|---|
| `MT5_LOGIN` | número de cuenta |
| `MT5_PASSWORD` | contraseña de **inversor** |
| `MT5_SERVER` | servidor del bróker (como aparece en MT5) |
| `DATA_REPO` | `Stv-Quant/TradeNote-datos` |
| `DATA_TOKEN` | el token del paso 1 |

Opcional: `MT5_INSTALLER_URL` si tu bróker exige su propio instalador de MT5.
Los secretos nunca se imprimen en los registros. GitHub pausa las tareas programadas de un repo
sin actividad por 60 días: si pasa, entra a *Actions* y pulsa *Enable workflow*.

## Instalador para cualquier PC con Windows
Doble clic en **crear-instalador.bat** (una sola vez, en tu PC). Arma `dist\TradeNote-Instalador.exe`:
un solo archivo que instala TradeNote en cualquier Windows 10/11 de 64 bits, sin Python ni permisos de
administrador. Crea el acceso directo, puede abrirse al encender el PC y se desinstala desde Windows.
Tus datos nunca van dentro del instalador; en cada PC se guardan en `%LOCALAPPDATA%\TradeNote`.
Como no está firmado, Windows puede mostrar “Windows protegió tu PC”: pulsa *Más información → Ejecutar de todas formas*.

## En el PC (opcional, al instante)
Doble clic en **iniciar.bat**. La primera vez instala Python y el conector de MetaTrader 5 y deja un acceso
directo en el escritorio. Con MT5 abierto, la pestaña **Cuenta** se actualiza cada pocos segundos, tus
operaciones cerradas pasan solas al diario (🤖 bot o ✋ manual) y, si conectaste el repo, se publican para el celular.

## Bot o manual
Una operación es 🤖 **Bot** si la abrió un Asesor Experto (o tiene número mágico); si no, ✋ **Manual**
(con el origen: PC, móvil o web). En el diario puedes filtrar y comparar Bot vs. manual.

## Fuentes
Calendario: feed público de ForexFactory. Cotizaciones: Yahoo Finance (con retraso). En la app publicada se
actualizan cada 30 min. Datos macro (Fed, BCE, BoJ, China): cargados el 18-dic-2026 y editables en Mercados.
Las flechas de consecuencias son el escenario típico de manual, no una recomendación.
