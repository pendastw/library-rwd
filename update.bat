@echo off
setlocal
cd /d "%~dp0"
title Library server - update and start

where git >nul 2>&1
if errorlevel 1 (
  echo Git was not found. Install Git and try again.
  pause
  exit /b 1
)
git rev-parse --is-inside-work-tree >nul 2>&1
if errorlevel 1 (
  echo This folder is not a Git working tree.
  pause
  exit /b 1
)
for /f "delims=" %%B in ('git branch --show-current') do set "LIBRARY_BRANCH=%%B"
if not "%LIBRARY_BRANCH%"=="main" (
  echo Switch to the main branch before updating.
  pause
  exit /b 1
)
git diff --quiet --ignore-submodules --
if errorlevel 1 (
  echo Tracked files have local changes. Update stopped to protect them.
  echo Save or commit those changes before updating.
  pause
  exit /b 1
)
git diff --cached --quiet --ignore-submodules --
if errorlevel 1 (
  echo Staged changes exist. Update stopped to protect them.
  pause
  exit /b 1
)
netstat -ano -p tcp | findstr /R /C:":3000 .*LISTENING" >nul
if not errorlevel 1 (
  echo Port 3000 is already in use. Close the existing server window first.
  pause
  exit /b 1
)

rem Read this entire block before the update, since Git can replace update.bat.
(
  echo Fetching updates from GitHub...
  git fetch origin main
  if errorlevel 1 (
    echo Fetch failed. Check the network and GitHub access.
    pause
    exit /b 1
  )
  git merge --ff-only origin/main
  if errorlevel 1 (
    echo Update failed. No forced reset was performed.
    pause
    exit /b 1
  )
  if not exist "start-library.bat" (
    echo start-library.bat was not found after the update.
    pause
    exit /b 1
  )
  echo Update complete. Starting the server...
  call "%~dp0start-library.bat"
)
