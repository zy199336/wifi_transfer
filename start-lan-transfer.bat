@echo off
setlocal

cd /d "%~dp0"

echo ========================================
echo LAN File Transfer
echo ========================================
echo.

netstat -ano | findstr /R /C:":8080 .*LISTENING" >nul
if not errorlevel 1 (
  echo Server is already running on port 8080.
  echo Opening web page...
  start "" "http://127.0.0.1:8080/app"
  echo.
  echo If you want to stop it, close the existing server window or end the node.exe process using port 8080.
  pause
  exit /b 0
)

where npm >nul 2>nul
if errorlevel 1 (
  echo [ERROR] npm was not found. Please install Node.js 24 or newer first.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [1/3] Installing dependencies...
  call npm install
  if errorlevel 1 (
    echo [ERROR] npm install failed.
    pause
    exit /b 1
  )
) else (
  echo [1/3] Dependencies already installed.
)

echo [2/3] Building frontend...
call npm run build --workspace frontend
if errorlevel 1 (
  echo [ERROR] Frontend build failed.
  pause
  exit /b 1
)

echo [3/3] Starting backend on port 8080...
echo.
echo Open this machine:
echo   http://127.0.0.1:8080/app
echo.
echo Other LAN devices:
echo   Open the LAN URL shown at the top of the web page.
echo.
echo Press Ctrl+C to stop the server.
echo.

start "" "http://127.0.0.1:8080/app"
call npm run dev --workspace backend

echo.
echo Server stopped.
pause
