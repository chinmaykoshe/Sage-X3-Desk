@echo off
if "%~1"=="--bg" goto run_bg
powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath 'cmd.exe' -ArgumentList '/c \"\"%~f0\" --bg\"' -WindowStyle Hidden"
exit /b 0

:run_bg
cd /d "%~dp0"
if not exist "%~dp0logs" mkdir "%~dp0logs"
(
  node "%~dp0kill-ports.cjs"
  node "%~dp0tailscale-setup.cjs"
  node "%~dp0ai\start-ai.cjs"
  node "%~dp0start-bg.cjs"
) >> "%~dp0logs\startup.log" 2>&1
exit /b 0
