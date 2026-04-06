Set-Location -LiteralPath $PSScriptRoot

function Test-Url($url) {
    try {
        Invoke-WebRequest -UseBasicParsing $url -TimeoutSec 2 | Out-Null
        return $true
    } catch {
        return $false
    }
}

function Start-LocalServer {
    if (Test-Url "http://127.0.0.1:8000/") {
        Write-Host "Servidor ya activo en 127.0.0.1:8000" -ForegroundColor Green
        return
    }

    if (-not (Test-Path ".\.venv\Scripts\python.exe")) {
        Write-Host "ERROR: No existe .venv\Scripts\python.exe" -ForegroundColor Red
        exit 1
    }

    Write-Host "Iniciando servidor local..." -ForegroundColor Yellow
    Start-Process powershell -ArgumentList @(
        "-NoExit",
        "-ExecutionPolicy","Bypass",
        "-Command",
        "Set-Location -LiteralPath '$PSScriptRoot'; .\.venv\Scripts\python.exe -m uvicorn server:app --host 127.0.0.1 --port 8000 --reload"
    ) | Out-Null

    $ok = $false
    1..25 | ForEach-Object {
        Start-Sleep -Milliseconds 700
        if (Test-Url "http://127.0.0.1:8000/") { $ok = $true; break }
    }

    if (-not $ok) {
        Write-Host "ERROR: El servidor no respondió." -ForegroundColor Red
        exit 1
    }
}

Start-LocalServer

Write-Host "Abriendo propuesta web de escritorio..." -ForegroundColor Cyan
try {
    Start-Process "msedge" "--app=http://127.0.0.1:8000/desktop.html"
} catch {
    Start-Process "http://127.0.0.1:8000/desktop.html"
}
