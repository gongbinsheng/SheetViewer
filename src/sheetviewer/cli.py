"""Command line: start the local server and open the browser."""

from __future__ import annotations

import argparse
import socket
import sys
import threading
import webbrowser
from pathlib import Path

import uvicorn

from . import __version__

DEFAULT_PORT = 8765


def _port_free(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        try:
            s.bind(("127.0.0.1", port))
        except OSError:
            return False
        return True


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="sheetviewer", description="View Excel sheets one row at a time.")
    parser.add_argument("file", nargs="?", help="Excel file to open (.xlsx, .xlsm, .xlsb, .xls, .ods)")
    parser.add_argument("--port", type=int, default=None, help=f"port to listen on (default {DEFAULT_PORT}, or a free one)")
    parser.add_argument("--no-browser", action="store_true", help="do not open a browser window")
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    args = parser.parse_args(argv)

    from .app import create_app  # imported late so --help/--version stay fast

    if args.file and not Path(args.file).expanduser().is_file():
        parser.error(f"file not found: {args.file}")

    try:
        app = create_app(initial_path=args.file)
    except Exception as exc:  # e.g. unreadable workbook
        detail = getattr(exc, "detail", exc)
        print(f"sheetviewer: {detail}", file=sys.stderr)
        return 1

    if args.port is not None:
        port = args.port
    else:
        port = DEFAULT_PORT if _port_free(DEFAULT_PORT) else _free_port()
    url = f"http://127.0.0.1:{port}/"
    print(f"SheetViewer {__version__} running at {url}  (press Ctrl+C to stop)")
    if not args.no_browser:
        threading.Timer(0.8, webbrowser.open, args=(url,)).start()
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
