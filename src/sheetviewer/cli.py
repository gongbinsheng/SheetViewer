"""Command line: start the local server, and optionally open the browser."""

from __future__ import annotations

import argparse
import shutil
import socket
import subprocess
import sys
import threading
import webbrowser
from collections.abc import Callable
from pathlib import Path

import uvicorn

from . import __version__

DEFAULT_PORT = 6789

BROWSERS = ("default", "safari", "firefox", "chrome", "edge")

# macOS application names, for `open -a`.
_MAC_APPS = {"safari": "Safari", "firefox": "Firefox", "chrome": "Google Chrome", "edge": "Microsoft Edge"}
# Windows names that `start` can find through the App Paths registry.
_WIN_EXES = {"firefox": "firefox", "chrome": "chrome", "edge": "msedge"}
# Linux executables to look for on PATH, in order.
_LINUX_EXES = {
    "firefox": ("firefox",),
    "chrome": ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser"),
    "edge": ("microsoft-edge", "microsoft-edge-stable"),
}


class BrowserUnavailable(Exception):
    pass


def browser_command(
    browser: str,
    url: str,
    platform: str = sys.platform,
    which: Callable[[str], str | None] = shutil.which,
) -> list[str]:
    """The command that opens `url` in a named browser (not "default")."""
    if platform == "darwin":
        return ["open", "-a", _MAC_APPS[browser], url]
    if platform.startswith("win"):
        if browser not in _WIN_EXES:
            raise BrowserUnavailable(f"{browser} is not available on Windows")
        return ["cmd", "/c", "start", "", _WIN_EXES[browser], url]
    for exe in _LINUX_EXES.get(browser, ()):
        found = which(exe)
        if found:
            return [found, url]
    raise BrowserUnavailable(f"could not find {browser} on this computer")


def open_browser(url: str, browser: str) -> None:
    """Open `url`; on failure, say so and leave the server running."""
    try:
        if browser == "default":
            if not webbrowser.open(url):
                raise BrowserUnavailable("could not find a web browser")
            return
        result = subprocess.run(browser_command(browser, url), capture_output=True, text=True)
        if result.returncode != 0:
            raise BrowserUnavailable(result.stderr.strip() or f"could not open {browser}")
    except (BrowserUnavailable, OSError) as exc:
        print(f"sheetviewer: {exc}. Open {url} in a browser yourself.", file=sys.stderr)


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


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(prog="sheetviewer", description="View Excel sheets one row at a time.")
    parser.add_argument("file", nargs="?", help="Excel file to open (.xlsx, .xlsm, .xlsb, .xls, .ods)")
    parser.add_argument("--port", type=int, default=None, help=f"port to listen on (default {DEFAULT_PORT}, or a free one)")
    parser.add_argument(
        "--browser",
        nargs="?",
        const="default",
        default=None,
        metavar="BROWSER",
        help="open the app in a browser: " + ", ".join(BROWSERS) + " (default: your default browser)",
    )
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    args = parser.parse_args(argv)

    if args.browser is not None and args.browser.lower() not in BROWSERS:
        # `--browser report.xlsx`: the value is the file, not a browser name.
        if args.file is None:
            args.file, args.browser = args.browser, "default"
        else:
            parser.error(f"--browser: unknown browser {args.browser!r} (choose from {', '.join(BROWSERS)})")
    if args.browser is not None:
        args.browser = args.browser.lower()
    if args.file and not Path(args.file).expanduser().is_file():
        parser.error(f"file not found: {args.file}")
    return args


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)

    from .app import create_app  # imported late so --help/--version stay fast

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
    if args.browser:
        threading.Timer(0.8, open_browser, args=(url, args.browser)).start()
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
