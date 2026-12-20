@echo off
setlocal EnableExtensions

:: Resolve project root (supports running from workspace root or skill-reel-platform)
set "SCRIPT_DIR=%~dp0"
if "%SCRIPT_DIR:~-1%"=="\" set "SCRIPT_DIR=%SCRIPT_DIR:~0,-1%"

if exist "%SCRIPT_DIR%\skill-reel-platform\backend\app\main.py" (
    set "APP_DIR=%SCRIPT_DIR%\skill-reel-platform"
) else if exist "%SCRIPT_DIR%\backend\app\main.py" (
    set "APP_DIR=%SCRIPT_DIR%"
) else (
    echo [ERROR] Could not locate skill-reel-platform\backend\app\main.py.
    pause
    exit /b 1
)

set "BACKEND_DIR=%APP_DIR%\backend"
set "FRONTEND_DIR=%APP_DIR%\frontend"
set "VENV_PY=%BACKEND_DIR%\.venv\Scripts\python.exe"

echo =====================================================
echo   Starting SkillPulse (Mobile + LAN Preview Mode)
echo =====================================================
echo.

:: Ensure Python virtual environment and dependencies exist
if not exist "%VENV_PY%" (
    where python >nul 2>nul
    if errorlevel 1 (
        echo [ERROR] Python is not installed or not in PATH.
        pause
        exit /b 1
    )
    echo [1/5] Creating backend virtual environment...
    python -m venv "%BACKEND_DIR%\.venv"
    if errorlevel 1 (
        echo [ERROR] Failed to create Python virtual environment.
        pause
        exit /b 1
    )
    echo [2/5] Installing backend dependencies...
    "%VENV_PY%" -m pip install -r "%BACKEND_DIR%\requirements.txt"
    if errorlevel 1 (
        echo [ERROR] Failed to install backend dependencies.
        pause
        exit /b 1
    )
) else (
    echo [1/5] Backend virtual environment found.
)

:: Initialize/seed demo database if empty (idempotent; preserves existing data)
echo [2/5] Initializing demo database ^& accounts...
pushd "%BACKEND_DIR%"
"%VENV_PY%" -m app.seed --demo --sample-feed
if errorlevel 1 (
    popd
    echo [ERROR] Database initialization/seed failed.
    pause
    exit /b 1
)
"%VENV_PY%" -m app.otp_setup --check
popd

:: Ensure frontend dependencies exist
where npm >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js / npm is not installed or not in PATH.
    pause
    exit /b 1
)

if not exist "%FRONTEND_DIR%\node_modules" (
    echo [3/5] Installing frontend dependencies...
    pushd "%FRONTEND_DIR%"
    call npm install
    if errorlevel 1 (
        popd
        echo [ERROR] Failed to install frontend dependencies.
        pause
        exit /b 1
    )
    popd
) else (
    echo [3/5] Frontend dependencies found.
)

:: Detect local LAN IPv4 so phones on the same Wi-Fi can reach the backend and frontend
echo [4/5] Detecting local Wi-Fi / LAN IP...
set "LAN_IP="
for /f "usebackq delims=" %%I in (`powershell -NoProfile -Command "$ip = ([System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | Where-Object { $_.OperationalStatus -eq 'Up' -and $_.NetworkInterfaceType -ne 'Loopback' } | ForEach-Object { $_.GetIPProperties() } | Where-Object { $_.GatewayAddresses.Count -gt 0 } | ForEach-Object { $_.UnicastAddresses } | Where-Object { $_.Address.AddressFamily -eq 'InterNetwork' -and -not $_.Address.ToString().StartsWith('169.254.') } | Select-Object -First 1).Address.ToString(); if (-not $ip) { $ip = '127.0.0.1' }; Write-Output $ip"`) do set "LAN_IP=%%I"
if not defined LAN_IP set "LAN_IP=127.0.0.1"

set "MOBILE_UI_URL=http://%LAN_IP%:5173/?mobile=1"
set "LOCAL_UI_URL=http://localhost:5173/?mobile=1"

echo [5/5] Stopping any old servers on ports 8000/5173 and launching on 0.0.0.0...
for /f "tokens=5" %%P in ('netstat -ano ^| findstr /R /C:":8000 .*LISTENING" /C:":5173 .*LISTENING"') do (
    if not "%%P"=="0" taskkill /PID %%P /T /F >nul 2>nul
)
start "SkillPulse Mobile Backend" /D "%BACKEND_DIR%" cmd /k "set CORS_ORIGINS=http://%LAN_IP%:5173,http://localhost:5173,http://127.0.0.1:5173&& .venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload"
start "SkillPulse Mobile Frontend" /D "%FRONTEND_DIR%" cmd /k "set VITE_MOBILE_APP=true&& npm run dev -- --host 0.0.0.0 --port 5173"

ping -n 4 127.0.0.1 >nul

:: Open a mobile-sized 9:16 (1080x1920 ratio) app window if Edge or Chrome is installed; otherwise default browser
set "BROWSER_EXE="
if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set "BROWSER_EXE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not defined BROWSER_EXE if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" set "BROWSER_EXE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
if not defined BROWSER_EXE if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "BROWSER_EXE=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER_EXE if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "BROWSER_EXE=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"

if defined BROWSER_EXE (
    start "" "%BROWSER_EXE%" --app="%LOCAL_UI_URL%" --window-size=450,800
) else (
    start "" "%LOCAL_UI_URL%"
)

echo.
echo SkillPulse Mobile Mode is running!
echo   Open on your phone (same Wi-Fi) : %MOBILE_UI_URL%
echo   Mobile preview on this PC       : %LOCAL_UI_URL%
echo.
echo   Demo Test Logins (or use the 1-click Demo Test buttons in the app):
echo     Seeker (with resume/certs): aarav@skillpulse.dev      / demo1234
echo     Gmail Seeker              : riyaverma.demo@gmail.com  / Demo@2026
echo     Verified Company          : recruiter@technova.dev    / demo1234
echo.
echo To configure real Gmail/SMS OTP delivery anytime, run setup-otp.bat.
echo Note: If your phone cannot connect, allow Python/Node through Windows Firewall.
echo Close the two server terminal windows when you want to stop the app.
echo.
echo Press any key to close this info window (servers will keep running)...
pause >nul
endlocal
