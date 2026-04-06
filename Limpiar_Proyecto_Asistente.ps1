param([switch]$RemoveVenv)
Set-Location -LiteralPath $PSScriptRoot
$targets = Get-ChildItem -Recurse -Force -ErrorAction SilentlyContinue | Where-Object {
    ($_.PSIsContainer -and $_.Name -eq "__pycache__" -and ($RemoveVenv -or $_.FullName -notlike "*\.venv\*")) -or
    (-not $_.PSIsContainer -and ($_.Extension -in @(".pyc", ".bak")) -and ($RemoveVenv -or $_.FullName -notlike "*\.venv\*")) -or
    ($_.PSIsContainer -and $_.Name -like "web_backup_*")
}
foreach ($item in $targets) {
    try {
        Remove-Item $item.FullName -Recurse -Force -ErrorAction Stop
        Write-Host "Eliminado: $($item.FullName)" -ForegroundColor Yellow
    } catch {
        Write-Host "No se pudo eliminar: $($item.FullName)" -ForegroundColor Red
    }
}
Write-Host "Limpieza completada." -ForegroundColor Green
