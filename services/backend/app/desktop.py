"""Helpers for the Windows edition: where data lives, running the migrations, parent watching."""
import os
import sys
import threading
import time
from pathlib import Path


def data_dir() -> Path:
    base = os.environ.get("SE_DATA_DIR")
    if base:
        path = Path(base)
    else:
        path = Path(os.environ.get("APPDATA") or Path.home()) / "Smart Engineer"
    path.mkdir(parents=True, exist_ok=True)
    return path


def sqlite_url(path: Path) -> str:
    return "sqlite:///" + path.as_posix()


def migrations_dir() -> Path:
    bundled = getattr(sys, "_MEIPASS", None)
    root = Path(bundled) if bundled else Path(__file__).parents[1]
    return root / "migrations"


def migrate(database_url: str) -> None:
    from alembic import command
    from alembic.config import Config
    config = Config()
    config.set_main_option("script_location", str(migrations_dir()))
    config.attributes["database_url"] = database_url
    command.upgrade(config, "head")


def parent_alive(pid: int) -> bool:
    if sys.platform == "win32":
        import ctypes
        handle = ctypes.windll.kernel32.OpenProcess(0x00100000, False, pid)  # SYNCHRONIZE
        if not handle:
            return False
        try:
            return ctypes.windll.kernel32.WaitForSingleObject(handle, 0) == 0x102  # WAIT_TIMEOUT
        finally:
            ctypes.windll.kernel32.CloseHandle(handle)
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def exit_with_parent(pid: int, interval: float = 2.0) -> None:
    """The local server never outlives the application window."""
    def watch():
        while parent_alive(pid):
            time.sleep(interval)
        os._exit(0)
    threading.Thread(target=watch, daemon=True).start()
