@echo off
setlocal EnableExtensions

set "SCRIPT_DIR=%~dp0"
if "%SCRIPT_DIR:~-1%"=="\" set "SCRIPT_DIR=%SCRIPT_DIR:~0,-1%"
set "BACKEND_DIR=%SCRIPT_DIR%\backend"
set "FRONTEND_DIR=%SCRIPT_DIR%\frontend"
set "DIST_OUT=%SCRIPT_DIR%\dist-exe"
set "VENV_PY=%BACKEND_DIR%\.venv\Scripts\python.exe"

echo [1/4] Building production React frontend bundle...
pushd "%FRONTEND_DIR%"
call npm run build
if errorlevel 1 (
    popd
    echo [ERROR] Frontend build failed.
    exit /b 1
)
popd

echo [2/4] Ensuring PyInstaller in backend venv...
if not exist "%VENV_PY%" (
    python -m venv "%BACKEND_DIR%\.venv" || exit /b 1
    "%VENV_PY%" -m pip install -r "%BACKEND_DIR%\requirements.txt" || exit /b 1
)
"%VENV_PY%" -m pip show pyinstaller >nul 2>nul || "%VENV_PY%" -m pip install pyinstaller || exit /b 1

echo [3/4] Packaging standalone SkillPulse-Demo.exe...
pushd "%BACKEND_DIR%"
"%VENV_PY%" -m PyInstaller ^
  --noconfirm ^
  --clean ^
  --onefile ^
  --name SkillPulse-Demo ^
  --distpath "%DIST_OUT%" ^
  --workpath "%TEMP%\skillpulse-pyi-work" ^
  --exclude-module pytest ^
  --exclude-module _pytest ^
  --exclude-module tkinter ^
  --add-data "app\data\skills_taxonomy.json;app\data" ^
  --add-data "seed_assets\sample_resume.pdf;seed_assets" ^
  --add-data "%FRONTEND_DIR%\dist;frontend_dist" ^
  --hidden-import uvicorn.logging ^
  --hidden-import uvicorn.loops ^
  --hidden-import uvicorn.loops.auto ^
  --hidden-import uvicorn.protocols ^
  --hidden-import uvicorn.protocols.http ^
  --hidden-import uvicorn.protocols.http.auto ^
  --hidden-import uvicorn.protocols.websockets ^
  --hidden-import uvicorn.protocols.websockets.auto ^
  --hidden-import uvicorn.lifespan ^
  --hidden-import uvicorn.lifespan.on ^
  --hidden-import pgvector.sqlalchemy ^
  --hidden-import sqlite3 ^
  desktop_launcher.py
if errorlevel 1 (
    popd
    echo [ERROR] PyInstaller packaging failed.
    exit /b 1
)
popd

echo [4/4] Built: %DIST_OUT%\SkillPulse-Demo.exe
endlocal
