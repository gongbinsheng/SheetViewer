"""Read workbooks with python-calamine into plain string grids."""

from __future__ import annotations

import datetime as dt
from dataclasses import dataclass, field
from pathlib import Path
from typing import IO, Any

import python_calamine as pc

SUPPORTED_SUFFIXES = {".xlsx", ".xlsm", ".xlsb", ".xls", ".ods"}


class ReadError(Exception):
    """Raised when a workbook cannot be opened or read."""


@dataclass
class Sheet:
    name: str
    rows: list[list[str]]
    # 0-based ((first_row, first_col), (last_row, last_col)) ranges
    merged: list[tuple[tuple[int, int], tuple[int, int]]] = field(default_factory=list)

    @property
    def width(self) -> int:
        return max((len(r) for r in self.rows), default=0)


@dataclass
class Workbook:
    filename: str
    sheet_names: list[str]
    _book: Any
    _sheets: dict[str, Sheet] = field(default_factory=dict)

    def sheet(self, name: str) -> Sheet:
        if name not in self.sheet_names:
            raise KeyError(name)
        if name not in self._sheets:
            self._sheets[name] = _load_sheet(self._book, name)
        return self._sheets[name]


def normalize(value: Any) -> str:
    """Turn a calamine cell value into display text."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, float):
        if value.is_integer() and abs(value) < 1e15:
            return str(int(value))
        return repr(value)
    if isinstance(value, dt.datetime):
        if value.time() == dt.time(0, 0):
            return value.date().isoformat()
        return value.isoformat(sep=" ", timespec="seconds")
    if isinstance(value, (dt.date, dt.time)):
        return value.isoformat()
    if isinstance(value, dt.timedelta):
        total = int(value.total_seconds())
        h, rem = divmod(abs(total), 3600)
        m, s = divmod(rem, 60)
        return f"{'-' if total < 0 else ''}{h}:{m:02d}:{s:02d}"
    return str(value)


def _load_sheet(book: Any, name: str) -> Sheet:
    try:
        raw = book.get_sheet_by_name(name)
        rows = [[normalize(v) for v in row] for row in raw.to_python(skip_empty_area=False)]
        merged = list(raw.merged_cell_ranges or [])
    except Exception as exc:  # calamine raises several error types
        raise ReadError(f"Could not read sheet {name!r}: {exc}") from exc
    # Trim trailing empty rows; keep leading ones so row numbers match Excel.
    while rows and not any(rows[-1]):
        rows.pop()
    return Sheet(name=name, rows=rows, merged=merged)


def _visible_sheet_names(book: Any) -> list[str]:
    try:
        return [
            m.name
            for m in book.sheets_metadata
            if m.typ == pc.SheetTypeEnum.WorkSheet and m.visible == pc.SheetVisibleEnum.Visible
        ] or list(book.sheet_names)
    except Exception:
        return list(book.sheet_names)


def open_workbook(source: str | Path | IO[bytes], filename: str | None = None) -> Workbook:
    """Open a workbook from a path or a binary file-like object."""
    try:
        if isinstance(source, (str, Path)):
            path = Path(source)
            filename = filename or path.name
            book = pc.CalamineWorkbook.from_path(str(path))
        else:
            book = pc.CalamineWorkbook.from_filelike(source)
    except Exception as exc:
        raise ReadError(f"Could not open {filename or 'workbook'}: {exc}") from exc
    return Workbook(filename=filename or "workbook", sheet_names=_visible_sheet_names(book), _book=book)


def column_letter(index: int) -> str:
    """0-based column index → Excel letter (0 → A, 26 → AA)."""
    letters = ""
    n = index + 1
    while n:
        n, rem = divmod(n - 1, 26)
        letters = chr(65 + rem) + letters
    return letters


def column_index(letter: str) -> int:
    """Excel letter → 0-based column index (A → 0)."""
    n = 0
    for ch in letter.strip().upper():
        if not "A" <= ch <= "Z":
            raise ValueError(f"Bad column letter: {letter!r}")
        n = n * 26 + (ord(ch) - 64)
    if n == 0:
        raise ValueError(f"Bad column letter: {letter!r}")
    return n - 1
