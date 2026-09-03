@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 圖書館查詢系統 (請勿關閉此視窗)

netstat -ano | findstr ":3000" | findstr "LISTENING" >nul
if not errorlevel 1 (
    echo [!] 無法啟動：連接埠 3000 已被其他程式使用。
    echo     若圖書館系統已經開啟，請直接使用原本的視窗。
    echo.
    pause
    exit /b 1
)

node server.js
set "SERVER_EXIT_CODE=%ERRORLEVEL%"
echo.
if "%SERVER_EXIT_CODE%"=="0" (
    echo [!] 伺服器已停止。
) else (
    echo [!] 伺服器異常停止，錯誤碼：%SERVER_EXIT_CODE%
    echo     請保留上方錯誤訊息以便排查。
)
pause
exit /b %SERVER_EXIT_CODE%
