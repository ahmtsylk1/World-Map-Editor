@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist "public\app.bundle.js" (
  echo Ilk derleme yapiliyor...
  call node build.mjs
  if errorlevel 1 (
    echo Derleme basarisiz!
    pause
    exit /b 1
  )
)
start "" "http://127.0.0.1:5200"
node server.mjs
pause
