Set-Location -LiteralPath $PSScriptRoot

if (-not (Test-Path ".\.venv\Scripts\python.exe")) {
    Write-Host "ERROR: No existe .venv\Scripts\python.exe" -ForegroundColor Red
    exit 1
}

Write-Host "Instalando dependencias opcionales de PyQt6..." -ForegroundColor Yellow
& ".\.venv\Scripts\python.exe" -m pip install -r ".\requirements_desktop.txt"

if ($LASTEXITCODE -ne 0) {
    Write-Host "ERROR: No se pudieron instalar las dependencias de escritorio." -ForegroundColor Red
    exit 1
}

Write-Host "OK: PyQt6 y Qt WebEngine listos." -ForegroundColor Green
