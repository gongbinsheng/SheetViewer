"""Build sample workbooks for tests and manual trials.

Run directly to write them to tests/fixtures/:

    uv run python tests/make_fixtures.py
"""

from __future__ import annotations

import datetime as dt
from pathlib import Path

import openpyxl

CUSTOMERS = ["Acme Co", "Globex", "Initech"]
STATUSES = ["Shipped", "Pending"]
N_ROWS = 30
EXTRA_COLS = 32  # A..H plus 32 extras = 40 columns (A..AN)

LONG_NOTE = "\n".join(
    f"Paragraph {i + 1}: the customer asked for a split shipment because the warehouse "
    f"could not fill the full order; follow-up email thread attached. " * 3
    for i in range(12)
)[:5000]


def messy_headers() -> list[str]:
    return ["Order ID", "Customer", "Status", "Date", "Amount", "Amount", "", "Notes"] + [
        f"Extra {i + 1}" for i in range(EXTRA_COLS)
    ]


def messy_records() -> list[list[object]]:
    records = []
    for i in range(N_ROWS):
        status = "" if i == N_ROWS - 1 else STATUSES[(i // 3) % 2]
        note = LONG_NOTE if i == 0 else f"Short note for order {10000 + i}"
        row: list[object] = [
            10000 + i,
            CUSTOMERS[i % 3],
            status,
            dt.date(2026, 11, 1) + dt.timedelta(days=i),
            100.0 + i,
            float(i),
            f"unnamed {i}",
            note,
        ]
        row += [f"x{i}-{j + 1}" for j in range(EXTRA_COLS)]
        records.append(row)
    return records


def build_messy_xlsx(path: Path) -> Path:
    """Title rows, header on row 4, 40 columns, dup/blank headers, footer after a blank row."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Data"
    ws["A1"] = "Weekly Sales Report"
    ws.merge_cells("A1:F1")
    ws["A2"] = "Generated 2026-11-30"
    # row 3 blank
    for c, h in enumerate(messy_headers(), start=1):
        if h:
            ws.cell(row=4, column=c, value=h)
    for r, rec in enumerate(messy_records(), start=5):
        for c, v in enumerate(rec, start=1):
            if v != "":
                ws.cell(row=r, column=c, value=v)
    footer = 5 + N_ROWS + 1  # one blank row, then footer
    ws.cell(row=footer, column=1, value="Total")
    ws.cell(row=footer, column=5, value=sum(100.0 + i for i in range(N_ROWS)))
    ws.cell(row=footer + 1, column=1, value="Note: figures unaudited")

    notes = wb.create_sheet("Notes")
    notes["A1"] = "Readme"
    notes["A2"] = "This sheet is not data."
    path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(path)
    return path


def build_simple_xls(path: Path) -> Path:
    """Legacy .xls with header on row 1."""
    import xlwt

    wb = xlwt.Workbook()
    ws = wb.add_sheet("Sheet1")
    for c, h in enumerate(["Name", "City", "Score"]):
        ws.write(0, c, h)
    for r, (n, city, s) in enumerate([("Ann", "Oslo", 3), ("Bo", "Lima", 4), ("Cy", "Oslo", 5)], start=1):
        ws.write(r, 0, n)
        ws.write(r, 1, city)
        ws.write(r, 2, s)
    path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(str(path))
    return path


if __name__ == "__main__":
    out = Path(__file__).parent / "fixtures"
    print(build_messy_xlsx(out / "messy.xlsx"))
    print(build_simple_xls(out / "simple.xls"))
