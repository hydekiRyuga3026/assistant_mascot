@echo off
color 0A
title INICIANDO MASCOTA VIRTUAL 3D

echo ===================================================
echo        INICIANDO MASCOTA VIRTUAL 3D
echo ===================================================
echo.

echo [1/4] Entrando al proyecto...
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
    echo [2/4] Creando entorno virtual...
    py -3 -m venv .venv
    if errorlevel 1 (
        echo.
        echo ERROR: No se pudo crear .venv
        pause
        exit /b 1
    )
)

echo [2/4] Iniciando servidor web...
start "Servidor Mascota Virtual" powershell -NoExit -ExecutionPolicy Bypass -Command ^
"Set-Location -LiteralPath '%~dp0'; .\.venv\Scripts\Activate.ps1; python -m pip install --upgrade pip; python -m pip install -r requirements.txt; python -m uvicorn server:app --host 127.0.0.1 --port 8000 --reload"

echo Esperando a que el servidor caliente...
timeout /t 8 /nobreak >nul

echo [3/4] Abriendo interfaz...
start msedge --app=http://127.0.0.1:8000

echo [4/4] Listo.
exit