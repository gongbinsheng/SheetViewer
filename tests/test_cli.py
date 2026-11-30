import pytest

from sheetviewer import __version__
from sheetviewer.cli import main


def test_version(capsys):
    with pytest.raises(SystemExit) as exc:
        main(["--version"])
    assert exc.value.code == 0
    assert __version__ in capsys.readouterr().out


def test_missing_file(capsys):
    with pytest.raises(SystemExit) as exc:
        main(["/no/such/file.xlsx"])
    assert exc.value.code == 2
    assert "file not found" in capsys.readouterr().err


def test_unreadable_file(tmp_path, capsys):
    bad = tmp_path / "bad.xlsx"
    bad.write_text("nope")
    assert main([str(bad)]) == 1
    assert "Could not open" in capsys.readouterr().err


FIXTURE = "tests/fixtures/messy.xlsx"


@pytest.mark.parametrize(
    ("argv", "browser", "file"),
    [
        ([], None, None),
        (["--browser"], "default", None),
        (["--browser", "chrome"], "chrome", None),
        (["--browser=Safari"], "safari", None),
        (["--browser", "edge", FIXTURE], "edge", FIXTURE),
        ([FIXTURE, "--browser"], "default", FIXTURE),
        (["--browser", FIXTURE], "default", FIXTURE),  # value is the file, not a browser
    ],
)
def test_open_argument(argv, browser, file):
    from sheetviewer.cli import parse_args

    args = parse_args(argv)
    assert args.browser == browser
    assert args.file == file


def test_open_unknown_browser(capsys):
    from sheetviewer.cli import parse_args

    with pytest.raises(SystemExit) as exc:
        parse_args([FIXTURE, "--browser", "opera"])
    assert exc.value.code == 2
    assert "unknown browser" in capsys.readouterr().err


def test_browser_commands():
    from sheetviewer.cli import BrowserUnavailable, browser_command

    url = "http://127.0.0.1:6789/"
    assert browser_command("chrome", url, "darwin") == ["open", "-a", "Google Chrome", url]
    assert browser_command("edge", url, "darwin") == ["open", "-a", "Microsoft Edge", url]

    installed = {"msedge.exe"}.__contains__
    assert browser_command("edge", url, "win32", win_installed=installed) == ["cmd", "/c", "start", "", "msedge.exe", url]
    with pytest.raises(BrowserUnavailable):
        browser_command("chrome", url, "win32", win_installed=installed)  # not installed
    with pytest.raises(BrowserUnavailable):
        browser_command("safari", url, "win32", win_installed=installed)  # not on Windows

    found = {"chromium": "/usr/bin/chromium"}
    assert browser_command("chrome", url, "linux", found.get) == ["/usr/bin/chromium", url]
    with pytest.raises(BrowserUnavailable):
        browser_command("firefox", url, "linux", found.get)


class _Done:
    def __init__(self, code):
        self.returncode = code


def _opener(calls, result=True):
    def open_default(url):
        calls.append(url)
        return result

    return open_default


def test_open_named_browser(monkeypatch):
    from sheetviewer import cli

    monkeypatch.setattr(cli.sys, "platform", "darwin")
    ran, defaults = [], []
    cli.open_browser("http://x/", "firefox", run=lambda cmd, **kw: ran.append(cmd) or _Done(0), open_default=_opener(defaults))
    assert ran == [["open", "-a", "Firefox", "http://x/"]]
    assert defaults == []


def test_missing_browser_falls_back_to_default(monkeypatch, capsys):
    from sheetviewer import cli

    monkeypatch.setattr(cli.sys, "platform", "darwin")
    defaults = []
    cli.open_browser("http://x/", "firefox", run=lambda cmd, **kw: _Done(1), open_default=_opener(defaults))
    assert defaults == ["http://x/"]
    assert "Firefox not found; opening your default browser instead" in capsys.readouterr().err


def test_unavailable_browser_falls_back(monkeypatch, capsys):
    from sheetviewer import cli

    def unavailable(browser, url):
        raise cli.BrowserUnavailable(browser)

    def run(cmd, **kw):
        raise AssertionError("nothing should run")

    monkeypatch.setattr(cli, "browser_command", unavailable)
    defaults = []
    cli.open_browser("http://x/", "safari", run=run, open_default=_opener(defaults))
    assert defaults == ["http://x/"]
    assert "Safari not found" in capsys.readouterr().err


def test_no_browser_at_all(capsys):
    from sheetviewer import cli

    cli.open_browser("http://x/", "default", open_default=_opener([], result=False))
    assert "could not open a web browser. Open http://x/ yourself." in capsys.readouterr().err
