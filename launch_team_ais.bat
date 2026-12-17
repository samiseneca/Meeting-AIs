@echo off
setlocal
set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"

echo ============================================
echo   Team AIs Open Studio - One-Click Launcher
echo ============================================

if not exist "%ROOT%\backend\.venv\Scripts\uvicorn.exe" (
    echo [ERROR] Python virtual environment not found at:
    echo   %ROOT%\backend\.venv
    pause
    exit /b 1
)

:: 1. Start Backend (:8000) if not already listening
netstat -ano | findstr ":8000 " | findstr "LISTENING" >nul 2>&1
if errorlevel 1 (
    echo [1/2] Starting Backend on http://127.0.0.1:8000 ...
    start "Team AIs Backend (:8000)" /D "%ROOT%\backend" cmd /k ".venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8000 --reload"
) else (
    echo [1/2] Backend is already running on :8000.
)

:: 2. Start Frontend (:3000) if not already listening
netstat -ano | findstr ":3000 " | findstr "LISTENING" >nul 2>&1
if errorlevel 1 (
    echo [2/2] Starting Frontend on http://localhost:3000 ...
    start "Team AIs Frontend (:3000)" /D "%ROOT%\frontend" cmd /k "npm.cmd run dev"
) else (
    echo [2/2] Frontend is already running on :3000.
)

:: 3. Wait for BOTH Backend (:8000/api/health) and Frontend (:3000) before opening browser
echo Waiting for Backend and Frontend to become ready...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$bOk=$false; $fOk=$false; for($i=0;$i -lt 60;$i++){ if(-not $bOk){ try { $r=Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:8000/api/health' -TimeoutSec 1; if($r.StatusCode -eq 200){ $bOk=$true } } catch {} }; if(-not $fOk){ try { $r=Invoke-WebRequest -UseBasicParsing -Uri 'http://localhost:3000' -TimeoutSec 1; if($r.StatusCode -ge 200){ $fOk=$true } } catch {} }; if($bOk -and $fOk){ break }; Start-Sleep -Milliseconds 500 }; Start-Process 'http://localhost:3000'"

echo Launched! Keep the Backend and Frontend windows open while using the app.
timeout /t 3 >nul
