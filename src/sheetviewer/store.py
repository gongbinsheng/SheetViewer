"""Save and load layouts as JSON files in the user's data folder."""

from __future__ import annotations

import json
import os
import re
from pathlib import Path

from platformdirs import user_data_dir

from .layout import ALL_COLUMNS, Layout

_WINDOWS_RESERVED = {"con", "prn", "aux", "nul", *(f"com{i}" for i in range(1, 10)), *(f"lpt{i}" for i in range(1, 10))}


class LayoutExists(Exception):
    pass


class LayoutNotFound(Exception):
    pass


class ReservedName(Exception):
    pass


def home_dir() -> Path:
    override = os.environ.get("SHEETVIEWER_HOME")
    return Path(override) if override else Path(user_data_dir("SheetViewer", appauthor=False))


def layouts_dir() -> Path:
    path = home_dir() / "layouts"
    path.mkdir(parents=True, exist_ok=True)
    return path


def slugify(name: str) -> str:
    slug = re.sub(r"[^\w-]+", "-", name.strip().lower()).strip("-_") or "layout"
    if slug in _WINDOWS_RESERVED:
        slug += "_"
    return slug[:100]


def _path(name: str) -> Path:
    return layouts_dir() / f"{slugify(name)}.json"


def list_layouts() -> list[str]:
    names = []
    for p in layouts_dir().glob("*.json"):
        try:
            names.append(Layout.model_validate_json(p.read_text(encoding="utf-8")).name)
        except Exception:
            continue  # skip hand-edited files that no longer parse
    return sorted(names, key=str.casefold)


def get_layout(name: str) -> Layout:
    path = _path(name)
    if not path.exists():
        raise LayoutNotFound(name)
    return Layout.model_validate_json(path.read_text(encoding="utf-8"))


def exists(name: str) -> bool:
    return _path(name).exists()


def save_layout(layout: Layout, overwrite: bool = False) -> Path:
    if layout.name.casefold() == ALL_COLUMNS.casefold():
        raise ReservedName(layout.name)
    path = _path(layout.name)
    if path.exists() and not overwrite:
        raise LayoutExists(layout.name)
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(layout.model_dump(mode="json"), indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    tmp.replace(path)
    return path


def delete_layout(name: str) -> None:
    path = _path(name)
    if not path.exists():
        raise LayoutNotFound(name)
    path.unlink()
