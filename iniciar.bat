@echo off
chcp 65001 >nul
title TradeNote
cd /d "%~dp0"

rem ---- 1. Buscar Python (o instalarlo solo la primera vez)
set "PY=" & set "PYARGS="
where py >nul 2>nul && (set "PY=py" & set "PYARGS=-3")
if not defined PY (python -c "import sys" >nul 2>nul && set "PY=python")
if not defined PY if exist "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" set "PY=%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
if not defined PY (
  echo.
  echo   Instalando Python, solo la primera vez. Tarda 1 o 2 minutos...
  winget install -e --id Python.Python.3.12 --scope user --silent --accept-package-agreements --accept-source-agreements
  if exist "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" set "PY=%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
)
if not defined PY (
  echo.
  echo   No pude instalar Python solo. Descargalo de python.org, marca "Add Python to PATH"
  echo   y vuelve a abrir este archivo.
  start "" https://www.python.org/downloads/
  pause
  exit /b 1
)

rem ---- 2. Conector de MetaTrader 5 (solo la primera vez)
"%PY%" %PYARGS% -c "import MetaTrader5" >nul 2>nul || (
  echo   Instalando el conector de MetaTrader 5, solo la primera vez...
  "%PY%" %PYARGS% -m pip install --user --quiet --disable-pip-version-check MetaTrader5
)

rem ---- 3. Acceso directo en el escritorio (solo la primera vez)
if not exist "%USERPROFILE%\Desktop\TradeNote.lnk" powershell -NoProfile -ExecutionPolicy Bypass -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\TradeNote.lnk');$s.TargetPath='%~dp0iniciar.bat';$s.WorkingDirectory='%~dp0';$s.IconLocation='%~dp0icons\tradenote.ico';$s.WindowStyle=7;$s.Save()" >nul 2>nul

rem ---- 4. Abrir
rem Busca un puerto libre (8765 o el siguiente desocupado) y abre el navegador solo
"%PY%" %PYARGS% server.py --abrir
pause
