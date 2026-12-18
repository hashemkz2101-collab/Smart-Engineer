"""Entry point of the desktop (Windows) backend: SQLite file, one local user, loopback only.

    python -m app.local_server --data-dir DIR [--port 18765]

The Windows app starts this program (packaged as se-backend.exe) next to its window.
"""
import argparse
import logging
import os
import sys
import threading
import time
from pathlib import Path

DEFAULT_PORT = 18765


def resource_dir() -> Path:
    """Folder that holds `migrations/` (inside the bundle when frozen)."""
    if getattr(sys, "frozen", False):
        return Path(getattr(sys, "_MEIPASS", Path(sys.executable).parent))
    return Path(__file__).parents[1]


def migrate(database_url: str) -> None:
    from alembic import command
    from alembic.config import Config

    config = Config()
    config.set_main_option("script_location", str(resource_dir() / "migrations"))
    os.environ["SE_DATABASE_URL"] = database_url  # read by migrations/env.py
    command.upgrade(config, "head")


def exit_with_parent(pid: int) -> None:
    """Stops this program when the window that started it is gone (Windows only), so that no
    backend stays behind holding the port and the database after a crash."""
    if sys.platform != "win32":
        return
    import ctypes

    SYNCHRONIZE, WAIT_TIMEOUT = 0x00100000, 0x102
    kernel32 = ctypes.windll.kernel32
    handle = kernel32.OpenProcess(SYNCHRONIZE, False, pid)
    if not handle:
        return

    def watch() -> None:
        while kernel32.WaitForSingleObject(handle, 0) == WAIT_TIMEOUT:
            time.sleep(2)
        os._exit(0)

    threading.Thread(target=watch, daemon=True).start()


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", required=True, type=Path)
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument("--parent-pid", type=int, default=0)
    args = parser.parse_args(argv)

    if args.parent_pid:
        exit_with_parent(args.parent_pid)
    args.data_dir.mkdir(parents=True, exist_ok=True)
    logging.basicConfig(filename=args.data_dir / "backend.log", level=logging.INFO,
                        format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    url = f"sqlite:///{(args.data_dir / 'smart-engineer.db').as_posix()}"
    os.environ["SE_LOCAL_MODE"] = "1"
    os.environ["SE_DATABASE_URL"] = url

    import uvicorn

    from app.main import create_app

    migrate(url)
    # no console exists in the packaged program: logs go to backend.log only
    uvicorn.run(create_app(), host="127.0.0.1", port=args.port, log_config=None)


if __name__ == "__main__":
    main()
