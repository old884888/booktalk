@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"

if not exist "scripts\launch-booktalk.ps1" (
  echo [X] scripts\launch-booktalk.ps1 not found.
  pause
  exit /b 1
)

set "PS=powershell"
where pwsh >nul 2>nul && set "PS=pwsh"

%PS% -NoProfile -ExecutionPolicy Bypass -File "scripts\launch-booktalk.ps1" start
set "CODE=%ERRORLEVEL%"
if not "%CODE%"=="0" (
  echo.
  pause
  exit /b %CODE%
)
ping -n 3 127.0.0.1 >nul
exit /b 0
