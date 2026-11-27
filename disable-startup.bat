@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$p = Join-Path ([Environment]::GetFolderPath('Startup')) 'Library server.lnk'; if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Force }"
if errorlevel 1 (
  echo Could not remove the startup shortcut.
  pause
  exit /b 1
)
echo Startup shortcut removed for the current Windows user.
pause
