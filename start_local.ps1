param(
    [switch]$Refresh,
    [int]$Port = 8080
)

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$WebDir = Join-Path $Root "web"
$BotScript = Join-Path $Root "bot\fetch_data.py"

if ($Refresh) {
    Write-Host "[Ambiançage de pro] Actualisation des données F1, MotoGP & RSS..." -ForegroundColor Cyan
    python $BotScript
}

$LocalIp = (Get-NetIPAddress -AddressFamily IPv4 -InterfaceAlias "Wi-Fi*", "Ethernet*" -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notlike "169.254.*" -and $_.IPAddress -ne "127.0.0.1" } |
    Select-Object -First 1 -ExpandProperty IPAddress)

Write-Host ""
Write-Host "Ambiançage de pro est prêt :" -ForegroundColor Green
Write-Host "  PC      : http://localhost:$Port"
if ($LocalIp) {
    Write-Host "  Android : http://${LocalIp}:$Port (même Wi-Fi)"
    Write-Host "  Widget  : http://${LocalIp}:$Port/widget.html"
    Write-Host "  Carte   : http://localhost:$Port/carte-noel.html"
}
Write-Host ""
Write-Host "Ctrl+C pour arrêter." -ForegroundColor DarkGray

python -m http.server $Port --bind 0.0.0.0 --directory $WebDir
