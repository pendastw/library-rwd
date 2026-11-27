@echo off
setlocal
cd /d "%~dp0"
title Library server - keep this window open
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js was not found. Install Node.js and try again.
  pause
  exit /b 1
)
if not exist "server.js" (
  echo server.js was not found in this folder.
  pause
  exit /b 1
)
netstat -ano -p tcp | findstr /R /C:":3000 .*LISTENING" >nul
if not errorlevel 1 (
  echo Port 3000 is already in use. Close the existing server window first.
  pause
  exit /b 1
)
:loop
echo Starting library server...
node server.js
echo.
echo Server stopped. Restarting in 5 seconds. Close this window to stop.
timeout /t 5 /nobreak >nul
goto loop
