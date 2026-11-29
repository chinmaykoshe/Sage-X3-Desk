@echo off
setlocal
set "VBS=%TEMP%\sagex3_start_%RANDOM%.vbs"
set "PS=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
(
  echo Set WshShell = CreateObject("WScript.Shell"^)
  echo WshShell.Run Chr(34^) ^& "%PS%" ^& Chr(34^) ^& " -NoLogo -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -STA -File " ^& Chr(34^) ^& "%~dp0tray-app.ps1" ^& Chr(34^), 0, False
) > "%VBS%"
wscript //nologo "%VBS%"
del /f /q "%VBS%" >nul 2>&1
endlocal
exit /b 0
