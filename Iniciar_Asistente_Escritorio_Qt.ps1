param()
Set-Location -LiteralPath $PSScriptRoot

function Get-PythonPath {
    $py = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"
    if (Test-Path $py) { return $py }
    return $null
}

function Stop-StaleAssistantProcesses {
    $targets = @(
        "assistant_desktop_qt.py",
        "assistant_avatar_qt.py",
        "assistant_controls_qt.py",
        "uvicorn server:app"
    )
    Get-CimInstance Win32_Process | ForEach-Object {
        $cmd = [string]$_.CommandLine
        if (-not $cmd) { return }
        foreach ($needle in $targets) {
            if ($cmd -like "*${needle}*") {
                try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop } catch {}
                break
            }
        }
    }
}

function Reset-IpcRoot {
    $root = Join-Path $env:TEMP "assistant_qt_ipc"
    if (Test-Path $root) {
        try { Remove-Item $root -Recurse -Force -ErrorAction Stop } catch {}
    }
}

$py = Get-PythonPath
if (-not $py) {
    Write-Host "ERROR: No existe .venv\Scripts\python.exe" -ForegroundColor Red
    exit 1
}

Stop-StaleAssistantProcesses
Reset-IpcRoot
$env:AVATAR_QT_SESSION = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds().ToString()
$env:AVATAR_FORCE_CLEAN_START = "1"
$env:AVATAR_DEBUG_VISIBLE = "0"
$env:AVATAR_SERVER_PORT = if ($env:AVATAR_SERVER_PORT) { $env:AVATAR_SERVER_PORT } else { "8017" }
Write-Host "Sesion nueva: $env:AVATAR_QT_SESSION" -ForegroundColor Cyan
Start-Process -FilePath $py -ArgumentList ".\assistant_desktop_qt.py" -WorkingDirectory $PSScriptRoot
