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

# Display names; on macOS these are also the application names for `open -a`.
_NAMES = {"safari": "Safari", "firefox": "Firefox", "chrome": "Google Chrome", "edge": "Microsoft Edge"}
# Windows programs that `start` finds through the App Paths registry.
_WIN_EXES = {"firefox": "firefox.exe", "chrome": "chrome.exe", "edge": "msedge.exe"}
# Linux executables to look for on PATH, in order.
_LINUX_EXES = {
    "firefox": ("firefox",),
    "chrome": ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser"),
    "edge": ("microsoft-edge", "microsoft-edge-stable"),
}


class BrowserUnavailable(Exception):
    pass


def _win_app_installed(exe: str) -> bool:
    """Whether Windows has `exe` registered under App Paths (how `start` finds browsers)."""
    import winreg

    key = rf"Software\Microsoft\Windows\CurrentVersion\App Paths\{exe}"
    for root in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
        try:
            winreg.CloseKey(winreg.OpenKey(root, key))
            return True
        except OSError:
            continue
    return False


def browser_command(
    browser: str,
    url: str,
    platform: str | None = None,
    which: Callable[[str], str | None] = shutil.which,
    win_installed: Callable[[str], bool] | None = None,
) -> list[str]:
    """The command that opens `url` in a named browser (not "default").

    Raises BrowserUnavailable when the browser is known not to be installed.
    """
    platform = platform or sys.platform
    if platform == "darwin":
        return ["open", "-a", _NAMES[browser], url]
    if platform.startswith("win"):
        exe = _WIN_EXES.get(browser)
        if exe is None or not (win_installed or _win_app_installed)(exe):
            raise BrowserUnavailable(browser)
        return ["cmd", "/c", "start", "", exe, url]
    for exe in _LINUX_EXES.get(browser, ()):
        found = which(exe)
        if found:
            return [found, url]
    raise BrowserUnavailable(browser)


def open_browser(
    url: str,
    browser: str,
    run: Callable[..., subprocess.CompletedProcess] = subprocess.run,
    open_default: Callable[[str], bool] = webbrowser.open,
) -> None:
    """Open `url` in `browser`, falling back to the default browser if that one
    isn't installed. If nothing opens, say so and leave the server running."""
    if browser != "default":
        try:
            if run(browser_command(browser, url), capture_output=True, text=True).returncode == 0:
                return
        except (BrowserUnavailable, OSError):
            pass
        print(f"sheetviewer: {_NAMES[browser]} not found; opening your default browser instead.", file=sys.stderr)
    try:
        opened = open_default(url)
    except Exception:  # webbrowser can raise on odd setups
        opened = False
    if not opened:
        print(f"sheetviewer: could not open a web browser. Open {url} yourself.", file=sys.stderr)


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
