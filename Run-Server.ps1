# Run-Server.ps1
# Ejecuta el servidor local (FastAPI + Uvicorn) para la Mascota IA
# Uso: clic derecho > Run with PowerShell, o desde PS:
#   powershell -ExecutionPolicy Bypass -File .\Run-Server.ps1

Set-Location -LiteralPath $PSScriptRoot

# Activar venv si existe
if (Test-Path ".\.venv\Scripts\Activate.ps1") {
  . .\.venv\Scripts\Activate.ps1
} else {
  Write-Host "AVISO: No se encontró .\.venv\Scripts\Activate.ps1 (seguiré sin activar venv)." -ForegroundColor Yellow
}

# Arrancar
python -m uvicorn server:app --host 127.0.0.1 --port 8000 --reload
