import datetime as dt

import pytest

from sheetviewer.reader import ReadError, column_index, column_letter, normalize, open_workbook


def test_sheet_names(messy_xlsx):
    wb = open_workbook(messy_xlsx)
    assert wb.filename == "messy.xlsx"
    assert wb.sheet_names == ["Data", "Notes"]


def test_rows_keep_excel_positions(messy_xlsx):
    sheet = open_workbook(messy_xlsx).sheet("Data")
    assert sheet.rows[0][0] == "Weekly Sales Report"  # A1
    assert sheet.rows[3][:3] == ["Order ID", "Customer", "Status"]  # row 4
    assert sheet.rows[4][0] == "10000"  # 10000.0 shown as an integer
    assert sheet.rows[4][3] == "2026-11-01"
    assert sheet.width == 40
    assert sheet.rows[-1][0] == "Note: figures unaudited"


def test_merged_ranges(messy_xlsx):
    sheet = open_workbook(messy_xlsx).sheet("Data")
    assert ((0, 0), (0, 5)) in sheet.merged


def test_open_from_filelike(messy_xlsx):
    with open(messy_xlsx, "rb") as fh:
        wb = open_workbook(fh, filename="upload.xlsx")
    assert wb.filename == "upload.xlsx"
    assert wb.sheet("Data").rows[3][0] == "Order ID"


def test_xls(simple_xls):
    wb = open_workbook(simple_xls)
    rows = wb.sheet(wb.sheet_names[0]).rows
    assert rows[0] == ["Name", "City", "Score"]
    assert rows[1] == ["Ann", "Oslo", "3"]


def test_unknown_sheet(messy_xlsx):
    with pytest.raises(KeyError):
        open_workbook(messy_xlsx).sheet("Nope")


def test_bad_file(tmp_path):
    bad = tmp_path / "bad.xlsx"
    bad.write_text("not a workbook")
    with pytest.raises(ReadError):
        open_workbook(bad)


@pytest.mark.parametrize(
    "value,expected",
    [
        (None, ""),
        (3.0, "3"),
        (1.5, "1.5"),
        (True, "TRUE"),
        (dt.datetime(2026, 1, 2, 0, 0), "2026-01-02"),
        (dt.datetime(2026, 1, 2, 13, 5, 9), "2026-01-02 13:05:09"),
        (dt.date(2026, 1, 2), "2026-01-02"),
        (dt.timedelta(hours=26, minutes=3), "26:03:00"),
        ("text", "text"),
    ],
)
def test_normalize(value, expected):
    assert normalize(value) == expected


def test_column_letters():
    assert [column_letter(i) for i in (0, 25, 26, 39, 701, 702)] == ["A", "Z", "AA", "AN", "ZZ", "AAA"]
    assert [column_index(s) for s in ("A", "z", "AA", "AN", "AAA")] == [0, 25, 26, 39, 702]
    with pytest.raises(ValueError):
        column_index("1")
