@echo off
setlocal
cd /d "%~dp0"
if not exist "%~dp0start-library.bat" (
  echo start-library.bat was not found in this folder.
  pause
  exit /b 1
)
set "LIBRARY_LAUNCHER=%~dp0start-library.bat"
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$s = New-Object -ComObject WScript.Shell; $p = [Environment]::GetFolderPath('Startup'); $l = $s.CreateShortcut((Join-Path $p 'Library server.lnk')); $l.TargetPath = $env:LIBRARY_LAUNCHER; $l.WorkingDirectory = Split-Path -LiteralPath $env:LIBRARY_LAUNCHER; $l.Save()"
if errorlevel 1 (
  echo Could not create the startup shortcut.
  pause
  exit /b 1
)
echo Startup enabled for the current Windows user after sign-in.
pause
