$patterns = @(
  "assistant_desktop_qt.py",
  "assistant_avatar_qt.py",
  "assistant_controls_qt.py",
  "uvicorn server:app --host 127.0.0.1 --port 8000"
)

Get-CimInstance Win32_Process | ForEach-Object {
    $cmd = $_.CommandLine
    if (-not $cmd) { return }
    foreach ($p in $patterns) {
        if ($cmd -like "*$p*") {
            try {
                Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop
                Write-Host "Cerrado PID $($_.ProcessId): $p" -ForegroundColor Yellow
            } catch {}
            break
        }
    }
}
