@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo.
echo ==========================================
echo   Ambiancage de pro - Serveur local
echo ==========================================
echo.

set "IP="
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /R /C:"IPv4"') do (
    if not defined IP (
        for /f "tokens=* delims= " %%b in ("%%a") do set "IP=%%b"
    )
)

echo   PC      : http://localhost:8080
if defined IP (
    echo   Android : http://%IP%:8080  (meme Wi-Fi)
    echo   Widget  : http://%IP%:8080/widget.html
)
echo   Carte   : http://localhost:8080/carte-noel.html
echo.
echo   Ferme cette fenetre (ou Ctrl+C) pour arreter le serveur.
echo.

start "" "http://localhost:8080"
python -m http.server 8080 --bind 0.0.0.0 --directory web
pause
