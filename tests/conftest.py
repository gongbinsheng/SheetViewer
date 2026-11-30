from __future__ import annotations

from pathlib import Path

import pytest

from make_fixtures import build_messy_xlsx, build_simple_xls


@pytest.fixture(scope="session")
def messy_xlsx(tmp_path_factory) -> Path:
    return build_messy_xlsx(tmp_path_factory.mktemp("wb") / "messy.xlsx")


@pytest.fixture(scope="session")
def simple_xls(tmp_path_factory) -> Path:
    return build_simple_xls(tmp_path_factory.mktemp("wb") / "simple.xls")


@pytest.fixture(autouse=True)
def isolated_home(tmp_path, monkeypatch) -> Path:
    """Keep saved layouts out of the real user folder."""
    home = tmp_path / "home"
    monkeypatch.setenv("SHEETVIEWER_HOME", str(home))
    return home
