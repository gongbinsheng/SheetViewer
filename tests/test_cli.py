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
        main(["/no/such/file.xlsx", "--no-browser"])
    assert exc.value.code == 2
    assert "file not found" in capsys.readouterr().err


def test_unreadable_file(tmp_path, capsys):
    bad = tmp_path / "bad.xlsx"
    bad.write_text("nope")
    assert main([str(bad), "--no-browser"]) == 1
    assert "Could not open" in capsys.readouterr().err
