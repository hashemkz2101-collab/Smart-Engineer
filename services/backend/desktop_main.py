"""Entry point of the local server packaged with the Windows application.

Listens on 127.0.0.1 only; data is a SQLite file in %APPDATA%\\Smart Engineer."""
import argparse
import logging
import os
import sys

from app import desktop


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--parent-pid", type=int)
    args = parser.parse_args()

    data = desktop.data_dir()
    (data / "logs").mkdir(exist_ok=True)
    logging.basicConfig(filename=str(data / "logs" / "backend.log"), level=logging.INFO,
                        format="%(asctime)s %(levelname)s %(name)s %(message)s")
    log = logging.getLogger("smart-engineer")
    if sys.stderr is None:  # windowed process without a console
        sys.stderr = open(os.devnull, "w")
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w")
    try:
        url = desktop.sqlite_url(data / "smart-engineer.db")
        os.environ["SE_MODE"] = "desktop"
        os.environ["SE_DATABASE_URL"] = url
        desktop.migrate(url)
        from app.config import Settings
        from app.main import create_app
        app = create_app(Settings.from_env())
        if args.parent_pid:
            desktop.exit_with_parent(args.parent_pid)
        import uvicorn
        log.info("starting on 127.0.0.1:%s", args.port)
        uvicorn.run(app, host="127.0.0.1", port=args.port, log_config=None)
    except Exception:
        log.exception("the local server failed")
        raise


if __name__ == "__main__":
    main()
