@echo off
chcp 65001 >nul
setlocal
title Crear instalador de TradeNote
cd /d "%~dp0"
echo.
echo   ================================================
echo     TradeNote - crear instalador para Windows
echo   ================================================
echo   Crea dist\TradeNote-Instalador.exe: un solo archivo que instala TradeNote
echo   en cualquier PC con Windows 10 u 11 de 64 bits, sin instalar Python ni nada mas.
echo   Tus datos NO van dentro del instalador.
echo.

rem ---- 1. Python (solo en este PC, para armar el instalador)
set "PY=" & set "PYARGS="
where py >nul 2>nul && (set "PY=py" & set "PYARGS=-3")
if not defined PY (python -c "import sys" >nul 2>nul && set "PY=python")
if not defined PY if exist "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" set "PY=%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
if not defined PY (
  echo   [1/4] Instalando Python, solo la primera vez...
  winget install -e --id Python.Python.3.12 --scope user --silent --accept-package-agreements --accept-source-agreements
  if exist "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" set "PY=%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
)
if not defined PY (
  echo   No encontre Python. Instalalo desde python.org marcando "Add Python to PATH" y vuelve a abrir este archivo.
  start "" https://www.python.org/downloads/
  goto :fin
)
"%PY%" %PYARGS% -c "import struct,sys; sys.exit(0 if struct.calcsize('P')==8 else 1)" || (
  echo   Tu Python es de 32 bits. MetaTrader 5 necesita Python de 64 bits.
  goto :fin
)

rem ---- 2. Herramientas en una carpeta aparte (no toca tu Python)
echo   [1/4] Preparando herramientas...
if not exist "build\venv\Scripts\python.exe" "%PY%" %PYARGS% -m venv "build\venv" || goto :error
set "VPY=%CD%\build\venv\Scripts\python.exe"
"%VPY%" -m pip install --quiet --disable-pip-version-check --upgrade pip >nul 2>nul
"%VPY%" -m pip install --quiet --disable-pip-version-check pyinstaller MetaTrader5 || goto :error

rem ---- 3. Empaquetar la app en TradeNote.exe
echo   [2/4] Empaquetando TradeNote (1-3 minutos)...
taskkill /f /im TradeNote.exe >nul 2>nul
if exist "dist\TradeNote" rmdir /s /q "dist\TradeNote"
set "R=%CD%"
"%VPY%" -m PyInstaller --noconfirm --clean --log-level WARN --windowed --name TradeNote ^
  --icon "%R%\icons\tradenote.ico" --distpath "%R%\dist" --workpath "%R%\build\pyi" --specpath "%R%\build" ^
  --paths "%R%" --hidden-import mt5sync --hidden-import numpy --collect-all MetaTrader5 --collect-submodules numpy ^
  --add-data "%R%\index.html;." --add-data "%R%\sw.js;." --add-data "%R%\manifest.webmanifest;." ^
  --add-data "%R%\css;css" --add-data "%R%\js;js" --add-data "%R%\fonts;fonts" --add-data "%R%\icons;icons" ^
  "%R%\server.py" || goto :error
if not exist "dist\TradeNote\TradeNote.exe" goto :error
if not exist "dist\TradeNote\_internal\numpy" (
  echo   El paquete quedo sin numpy: el conector de MT5 no funcionaria.
  goto :error
)

rem ---- 4. Instalador con Inno Setup (gratis); si no se puede, un .zip portable
echo   [3/4] Creando el instalador...
set "ISCC="
if exist "%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe" set "ISCC=%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe"
if not defined ISCC if exist "%ProgramFiles(x86)%\Inno Setup 6\ISCC.exe" set "ISCC=%ProgramFiles(x86)%\Inno Setup 6\ISCC.exe"
if not defined ISCC if exist "%ProgramFiles%\Inno Setup 6\ISCC.exe" set "ISCC=%ProgramFiles%\Inno Setup 6\ISCC.exe"
if not defined ISCC (
  echo         Instalando Inno Setup, solo la primera vez...
  winget install -e --id JRSoftware.InnoSetup --silent --accept-package-agreements --accept-source-agreements >nul 2>nul
)
if not defined ISCC if exist "%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe" set "ISCC=%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe"
if not defined ISCC if exist "%ProgramFiles(x86)%\Inno Setup 6\ISCC.exe" set "ISCC=%ProgramFiles(x86)%\Inno Setup 6\ISCC.exe"
if not defined ISCC if exist "%ProgramFiles%\Inno Setup 6\ISCC.exe" set "ISCC=%ProgramFiles%\Inno Setup 6\ISCC.exe"

for /f %%v in ('powershell -NoProfile -Command "Get-Date -Format yyyy.MM.dd"') do set "TN_VERSION=%%v"
if defined ISCC (
  "%ISCC%" /Q "instalador\tradenote.iss" || goto :zip
  echo   [4/4] Listo.
  echo.
  echo   Instalador: %R%\dist\TradeNote-Instalador.exe
  echo   Copialo a cualquier PC con Windows 10/11 y abrelo. No pide permisos de administrador.
  explorer /select,"%R%\dist\TradeNote-Instalador.exe"
  goto :fin
)
:zip
echo   [4/4] No pude usar Inno Setup: creo una version portable en .zip
powershell -NoProfile -Command "Compress-Archive -Path 'dist\TradeNote\*' -DestinationPath 'dist\TradeNote-portable.zip' -Force" || goto :error
echo.
echo   Listo: %R%\dist\TradeNote-portable.zip
echo   En el otro PC: descomprimir y abrir TradeNote.exe
explorer /select,"%R%\dist\TradeNote-portable.zip"
goto :fin

:error
echo.
echo   Algo fallo al crear el instalador. Toma una foto de esta ventana y enviamela.
:fin
echo.
pause
