"""Layouts: which row is the header, which fields show, how they are arranged."""

from __future__ import annotations

import re
from typing import Annotated, Literal

from pydantic import BaseModel, Field, field_validator

from .reader import Sheet, column_index, column_letter

ALL_COLUMNS = "All columns"
LONG_TEXT_CHARS = 60  # in the built-in layout, columns with longer text get the full width

# Field width as a share of the page row.
Span = Literal["quarter", "third", "half", "two-thirds", "three-quarters", "full"]

# Field height: "auto" fits the text up to ~20 lines then scrolls; a number is a
# fixed height in lines (longer text scrolls inside); "unlimited" shows all text.
MAX_LINES = 50
Height = Literal["auto", "unlimited"] | Annotated[int, Field(ge=1, le=MAX_LINES)]


class FieldSpec(BaseModel):
    source: str = Field(description="Header text to look for")
    letter: str | None = Field(default=None, description="Column letter used if the header is not found")
    label: str | None = None
    span: Span = "half"
    height: Height = "auto"

    @field_validator("letter")
    @classmethod
    def _check_letter(cls, v: str | None) -> str | None:
        if v in (None, ""):
            return None
        column_index(v)  # raises ValueError on bad input
        return v.upper()


MAX_KEYWORDS = 200
_HEX_COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")


class Keyword(BaseModel):
    text: str = Field(min_length=1, max_length=200)
    color: str = Field(description="Background color, #rrggbb")

    @field_validator("text")
    @classmethod
    def _strip_text(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Keyword cannot be blank")
        return v

    @field_validator("color")
    @classmethod
    def _check_color(cls, v: str) -> str:
        if not _HEX_COLOR.match(v):
            raise ValueError("Color must look like #ffcc00")
        return v.lower()


class Layout(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    sheet: str | None = None
    header_row: int = Field(default=1, ge=1)
    data_start_row: int | None = Field(default=None, ge=1)
    stop_at_blank_row: bool = True
    filter_columns: list[str] = Field(default_factory=list)
    fields: list[FieldSpec] = Field(default_factory=list, description="Empty means every column")
    highlight_columns: list[str] = Field(default_factory=list, description="Columns searched for keywords")
    keywords: list[Keyword] = Field(default_factory=list, max_length=MAX_KEYWORDS)

    @field_validator("keywords")
    @classmethod
    def _dedupe_keywords(cls, v: list[Keyword]) -> list[Keyword]:
        seen: set[str] = set()
        out: list[Keyword] = []
        for kw in v:
            key = " ".join(kw.text.split()).casefold()
            if key not in seen:
                seen.add(key)
                out.append(kw)
        return out

    @field_validator("name")
    @classmethod
    def _strip_name(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Layout name cannot be blank")
        return v


def default_layout() -> Layout:
    # Keep every non-blank row: messy sheets often have blank rows above the real data.
    return Layout(name=ALL_COLUMNS, stop_at_blank_row=False)


class ResolvedField(BaseModel):
    header: str
    label: str
    letter: str
    index: int
    span: Span
    height: Height = "auto"


class ViewResult(BaseModel):
    headers: list[str]
    letters: list[str]
    fields: list[ResolvedField]
    filter_columns: list[str]
    highlight_columns: list[str] = Field(default_factory=list)
    keywords: list[Keyword] = Field(default_factory=list)
    rows: list[list[str]]
    row_numbers: list[int]
    warnings: list[str]


def _clean(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def build_headers(sheet: Sheet, header_row: int) -> list[str]:
    """Header names for every column, from a 1-based header row.

    Merged cells take the value of their top-left cell, blank names become
    "Column H", and repeated names get " (2)", " (3)", ...
    """
    width = sheet.width
    r = header_row - 1
    raw = list(sheet.rows[r]) if 0 <= r < len(sheet.rows) else []
    raw += [""] * (width - len(raw))

    for (r0, c0), (r1, c1) in sheet.merged:
        if r0 <= r <= r1 and 0 <= r0 < len(sheet.rows):
            value = sheet.rows[r0][c0] if c0 < len(sheet.rows[r0]) else ""
            for c in range(c0, min(c1, width - 1) + 1):
                if not raw[c]:
                    raw[c] = value

    headers: list[str] = []
    seen: dict[str, int] = {}
    for i, text in enumerate(raw):
        name = _clean(text) or f"Column {column_letter(i)}"
        if name in seen:
            seen[name] += 1
            candidate = f"{name} ({seen[name]})"
            while candidate in seen:
                seen[name] += 1
                candidate = f"{name} ({seen[name]})"
            name = candidate
        seen.setdefault(name, 1)
        headers.append(name)
    return headers


def _data_rows(sheet: Sheet, layout: Layout, width: int) -> tuple[list[list[str]], list[int]]:
    start = (layout.data_start_row or layout.header_row + 1) - 1
    rows: list[list[str]] = []
    numbers: list[int] = []
    for i in range(start, len(sheet.rows)):
        row = sheet.rows[i]
        if not any(cell.strip() for cell in row):
            if layout.stop_at_blank_row and rows:
                break
            continue
        rows.append(list(row) + [""] * (width - len(row)))
        numbers.append(i + 1)
    return rows, numbers


def apply_layout(sheet: Sheet, layout: Layout) -> ViewResult:
    warnings: list[str] = []
    width = sheet.width
    if layout.header_row > len(sheet.rows):
        warnings.append(f"Header row {layout.header_row} is past the end of the sheet ({len(sheet.rows)} rows).")
    headers = build_headers(sheet, layout.header_row)
    letters = [column_letter(i) for i in range(width)]
    rows, numbers = _data_rows(sheet, layout, width)

    fields: list[ResolvedField] = []
    if layout.fields:
        index_of = {h: i for i, h in enumerate(headers)}
        for spec in layout.fields:
            idx = index_of.get(spec.source)
            if idx is None and spec.letter is not None:
                li = column_index(spec.letter)
                if li < width:
                    idx = li
                    warnings.append(
                        f"Column “{spec.source}” not found; using column {spec.letter} "
                        f"(“{headers[li]}”) instead."
                    )
            if idx is None:
                warnings.append(f"Column “{spec.source}” not found in this sheet; it is skipped.")
                continue
            fields.append(
                ResolvedField(
                    header=headers[idx],
                    label=(spec.label or "").strip() or spec.source,
                    letter=letters[idx],
                    index=idx,
                    span=spec.span,
                    height=spec.height,
                )
            )
    else:
        for i, h in enumerate(headers):
            longest = max((len(r[i]) for r in rows), default=0)
            span = "full" if longest > LONG_TEXT_CHARS or "\n" in "".join(r[i] for r in rows[:50]) else "half"
            fields.append(ResolvedField(header=h, label=h, letter=letters[i], index=i, span=span))

    filter_columns: list[str] = []
    for name in layout.filter_columns:
        if name in headers:
            filter_columns.append(name)
        else:
            warnings.append(f"Filter column “{name}” not found in this sheet.")

    highlight_columns: list[str] = []
    for name in layout.highlight_columns:
        if name in headers:
            highlight_columns.append(name)
        else:
            warnings.append(f"Highlight column “{name}” not found in this sheet.")

    return ViewResult(
        headers=headers,
        letters=letters,
        fields=fields,
        filter_columns=filter_columns,
        highlight_columns=highlight_columns,
        keywords=list(layout.keywords),
        rows=rows,
        row_numbers=numbers,
        warnings=warnings,
    )
