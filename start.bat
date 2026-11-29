@echo off
if "%~1"=="--bg" goto run_bg
set "VBS=%TEMP%\sagex3_silent_%RANDOM%.vbs"
(
  echo Set WshShell = CreateObject("WScript.Shell"^)
  echo WshShell.Run "cmd /c " ^& Chr(34^) ^& Chr(34^) ^& "%~f0" ^& Chr(34^) ^& " --bg" ^& Chr(34^), 0, False
  echo WshShell.Run "powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File " ^& Chr(34^) ^& "%~dp0tray-app.ps1" ^& Chr(34^), 0, False
) > "%VBS%"
wscript //nologo "%VBS%"
del /f /q "%VBS%" >nul 2>&1
exit /b 0

:run_bg
cd /d "%~dp0"
if not exist "%~dp0logs" mkdir "%~dp0logs"
(
  node "%~dp0kill-ports.cjs" --complete
  node "%~dp0start-bg.cjs"
) >> "%~dp0logs\startup.log" 2>&1
exit /b 0
