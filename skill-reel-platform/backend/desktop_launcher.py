"""Standalone Windows EXE entry point bundling FastAPI backend + React frontend."""

from __future__ import annotations

import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser


def _data_root() -> Path:
    base = Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local")
    folder = base / "SkillPulseDemo"
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def _pick_port(preferred: int = 8000) -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        if sock.connect_ex(("127.0.0.1", preferred)) != 0:
            return preferred
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _open_app_window(url: str) -> None:
    candidates = [
        Path(os.environ.get("ProgramFiles(x86)", "")) / "Microsoft" / "Edge" / "Application" / "msedge.exe",
        Path(os.environ.get("ProgramFiles", "")) / "Microsoft" / "Edge" / "Application" / "msedge.exe",
        Path(os.environ.get("ProgramFiles", "")) / "Google" / "Chrome" / "Application" / "chrome.exe",
        Path(os.environ.get("ProgramFiles(x86)", "")) / "Google" / "Chrome" / "Application" / "chrome.exe",
    ]
    for browser in candidates:
        if browser.is_file():
            try:
                subprocess.Popen([str(browser), f"--app={url}", "--window-size=1180,820"])
                return
            except OSError:
                break
    webbrowser.open(url)


def main() -> None:
    data_dir = _data_root()
    db_path = data_dir / "skillpulse.db"
    uploads_dir = data_dir / "uploads"
    uploads_dir.mkdir(parents=True, exist_ok=True)

    port = _pick_port(8000)
    os.environ["DATABASE_URL"] = f"sqlite:///{db_path.as_posix()}"
    os.environ["UPLOAD_DIR"] = str(uploads_dir)
    os.environ["CORS_ORIGINS"] = f"http://127.0.0.1:{port},http://localhost:{port}"
    os.environ.setdefault("OTP_DEV_MODE", "false")

    meipass = getattr(sys, "_MEIPASS", None)
    if meipass:
        dist_dir = Path(meipass) / "frontend_dist"
        if dist_dir.is_dir():
            os.environ["SKILLPULSE_FRONTEND_DIST"] = str(dist_dir)
    elif "SKILLPULSE_FRONTEND_DIST" not in os.environ:
        local_dist = Path(__file__).resolve().parent.parent / "frontend" / "dist"
        if local_dist.is_dir():
            os.environ["SKILLPULSE_FRONTEND_DIST"] = str(local_dist)

    import uvicorn  # noqa: E402
    from app.main import app  # noqa: E402
    from app.seed import seed  # noqa: E402

    print("======================================================")
    print("  SkillPulse Standalone Demo App")
    print("======================================================")
    print(f"Data directory : {data_dir}")
    print("Initializing demo accounts, jobs & reels...")
    seed(include_demo=True, include_sample_feed=True)

    config = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning")
    server = uvicorn.Server(config)

    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()

    url = f"http://127.0.0.1:{port}"
    health_url = f"{url}/api/health"
    for _ in range(60):
        try:
            with urllib.request.urlopen(health_url, timeout=1) as resp:
                if resp.status == 200:
                    break
        except Exception:
            time.sleep(0.25)

    print(f"\nSkillPulse is running at: {url}")
    print("Demo Accounts (or use 1-Click Login on screen):")
    print("  Seeker : aarav@skillpulse.dev      / demo1234")
    print("  Gmail  : riyaverma.demo@gmail.com  / Demo@2026")
    print("  Company: recruiter@technova.dev    / demo1234")
    print("\nKeep this window open while using the app. Press Ctrl+C to stop.\n")
    _open_app_window(url)

    try:
        while thread.is_alive():
            time.sleep(0.5)
    except KeyboardInterrupt:
        server.should_exit = True
        thread.join(timeout=3)


if __name__ == "__main__":
    if getattr(sys, "frozen", False) and not os.environ.get("PATH", ""):
        os.environ["PATH"] = shutil.which("cmd") or ""
    main()
