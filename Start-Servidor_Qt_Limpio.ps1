Set-Location -LiteralPath $PSScriptRoot
$ServerPort = 8017

Get-CimInstance Win32_Process |
Where-Object {
  $_.Name -match 'python|pythonw|pwsh|powershell' -and
  $_.CommandLine -match 'uvicorn server:app|server:app --host 127\.0\.0\.1 --port|assistant_avatar_qt\.py|assistant_controls_qt\.py|assistant_desktop_qt\.py'
} |
ForEach-Object {
  try { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } catch {}
}

Start-Sleep -Milliseconds 700
$env:AVATAR_SERVER_PORT = "$ServerPort"
.\.venv\Scripts\python.exe -m uvicorn server:app --host 127.0.0.1 --port $ServerPort
