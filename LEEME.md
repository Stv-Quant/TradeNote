# TradeNote

Diario de trading con capturas, estudio de tus operaciones, calendario económico con predicciones y
consecuencias por activo, y lo que mueve a las bolsas de Nueva York, Europa y Asia.
**Todo funciona en tu PC.** No necesita cuentas, nube ni GitHub.

## Instalar en cualquier PC con Windows
1. Doble clic en **crear-instalador.bat** (una vez). Crea `dist\TradeNote-Instalador.exe`.
2. Abre `TradeNote-Instalador.exe` en el PC donde lo quieras (Windows 10/11 de 64 bits). No pide
   administrador ni instala Python. Deja un acceso directo **TradeNote** en el escritorio.

Como no está firmado, Windows puede mostrar “Windows protegió tu PC”: *Más información → Ejecutar de todas formas*.
Tus datos se guardan en `%LOCALAPPDATA%\TradeNote\datos` y nunca van dentro del instalador.
Haz respaldos desde **Ajustes → Descargar respaldo**.

Para usarlo sin instalar (desarrollo): doble clic en **iniciar.bat**.

## Uso
- **+** registra una operación: activo, compra o venta, gané o perdí y cuánto, captura y nota. Lo demás es opcional.
- **📷** en cada operación agrega capturas sin abrir el formulario (en el PC también puedes arrastrarlas).
- **Diario → Estudio**: en qué días, horas, activos y setups ganas o pierdes, y qué errores te cuestan.
- **Cuenta** (opcional): si abres MetaTrader 5 en el mismo PC, muestra la cuenta en vivo (solo lectura)
  y pasa tus operaciones cerradas al diario (🤖 bot o ✋ manual).
- **Celular**: en Cuenta aparece un código QR para abrir TradeNote desde el celular en la misma wifi.

## Fuentes
Calendario: feed público de ForexFactory. Cotizaciones: Yahoo Finance (con retraso).
Datos macro (Fed, BCE, BoJ, China): cargados el 18-dic-2026 y editables en Mercados.
Las flechas de consecuencias son el escenario típico de manual, no una recomendación.
