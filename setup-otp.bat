@echo off
setlocal EnableExtensions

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
set "VENV_PY=%BACKEND_DIR%\.venv\Scripts\python.exe"

if not exist "%VENV_PY%" (
    where python >nul 2>nul
    if errorlevel 1 (
        echo [ERROR] Python is not installed or not in PATH.
        pause
        exit /b 1
    )
    echo Creating backend virtual environment...
    python -m venv "%BACKEND_DIR%\.venv" || (pause & exit /b 1)
    "%VENV_PY%" -m pip install -r "%BACKEND_DIR%\requirements.txt" || (pause & exit /b 1)
)

pushd "%BACKEND_DIR%"
"%VENV_PY%" -m app.otp_setup
set "RC=%errorlevel%"
popd

echo.
if "%RC%"=="0" (
    echo Setup complete. Next time you launch run-app.bat or run-mobile.bat, OTPs will send live to every device.
) else (
    echo Setup did not complete (exit code %RC%).
)
pause
endlocal
