import pytest
from pydantic import ValidationError

from make_fixtures import LONG_NOTE, N_ROWS
from sheetviewer.layout import MAX_KEYWORDS, FieldSpec, Keyword, Layout, apply_layout, build_headers, default_layout
from sheetviewer.reader import Sheet, open_workbook


@pytest.fixture
def data_sheet(messy_xlsx):
    return open_workbook(messy_xlsx).sheet("Data")


def test_headers_from_row_4(data_sheet):
    headers = build_headers(data_sheet, 4)
    assert headers[:8] == ["Order ID", "Customer", "Status", "Date", "Amount", "Amount (2)", "Column G", "Notes"]
    assert len(headers) == 40
    assert headers[-1] == "Extra 32"


def test_merged_header_fills_across():
    sheet = Sheet(name="s", rows=[["Q1", "", "Name"], ["1", "2", "x"]], merged=[((0, 0), (0, 1))])
    assert build_headers(sheet, 1) == ["Q1", "Q1 (2)", "Name"]


def test_duplicate_suffix_does_not_collide():
    sheet = Sheet(name="s", rows=[["A", "A (2)", "A"]])
    assert build_headers(sheet, 1) == ["A", "A (2)", "A (3)"]


def test_header_whitespace_is_collapsed():
    sheet = Sheet(name="s", rows=[["  Order\nID  ", "x"]])
    assert build_headers(sheet, 1)[0] == "Order ID"


def test_layout_selects_fields_and_stops_at_blank_row(data_sheet):
    layout = Layout(
        name="Messy",
        header_row=4,
        filter_columns=["Customer", "Status"],
        fields=[
            FieldSpec(source="Order ID", label="Order"),
            FieldSpec(source="Customer"),
            FieldSpec(source="Notes", span="full"),
        ],
    )
    result = apply_layout(data_sheet, layout)
    assert [f.label for f in result.fields] == ["Order", "Customer", "Notes"]
    assert [f.letter for f in result.fields] == ["A", "B", "H"]
    assert result.fields[2].span == "full"
    assert len(result.rows) == N_ROWS  # footer after the blank row is excluded
    assert result.row_numbers[0] == 5
    assert result.row_numbers[-1] == 4 + N_ROWS
    assert result.rows[0][7] == LONG_NOTE
    assert result.filter_columns == ["Customer", "Status"]
    assert result.warnings == []
    assert all(len(r) == 40 for r in result.rows)


def test_without_stop_at_blank_row_includes_footer(data_sheet):
    layout = Layout(name="x", header_row=4, stop_at_blank_row=False)
    result = apply_layout(data_sheet, layout)
    assert len(result.rows) == N_ROWS + 2
    assert result.rows[-1][0] == "Note: figures unaudited"


def test_data_start_row(data_sheet):
    result = apply_layout(data_sheet, Layout(name="x", header_row=4, data_start_row=10))
    assert result.row_numbers[0] == 10


def test_letter_fallback_and_missing_fields(data_sheet):
    layout = Layout(
        name="x",
        header_row=4,
        fields=[FieldSpec(source="Comments", letter="H"), FieldSpec(source="Gone")],
        filter_columns=["Region"],
    )
    result = apply_layout(data_sheet, layout)
    assert [f.header for f in result.fields] == ["Notes"]
    assert result.fields[0].label == "Comments"
    assert len(result.warnings) == 3
    assert "using column H" in result.warnings[0]
    assert "Gone" in result.warnings[1]
    assert "Region" in result.warnings[2]


def test_default_layout_shows_all_columns(data_sheet):
    result = apply_layout(data_sheet, default_layout())
    assert len(result.fields) == 40
    assert result.fields[0].header == "Weekly Sales Report"
    # every non-blank row below row 1 is a record: row 2, row 4, the data rows and the footer
    assert result.row_numbers[:3] == [2, 4, 5]
    assert len(result.rows) == 2 + N_ROWS + 2


def test_default_layout_marks_long_text_full(data_sheet):
    result = apply_layout(data_sheet, Layout(name="x", header_row=4))
    by_header = {f.header: f for f in result.fields}
    assert by_header["Notes"].span == "full"
    assert by_header["Customer"].span == "half"


def test_header_row_past_end(data_sheet):
    result = apply_layout(data_sheet, Layout(name="x", header_row=999))
    assert result.rows == []
    assert "past the end" in result.warnings[0]


def test_validation():
    with pytest.raises(ValidationError):
        Layout(name="   ")
    with pytest.raises(ValidationError):
        Layout(name="x", header_row=0)
    with pytest.raises(ValidationError):
        FieldSpec(source="a", letter="1")
    assert FieldSpec(source="a", letter="h").letter == "H"


@pytest.mark.parametrize("span", ["quarter", "third", "half", "two-thirds", "three-quarters", "full"])
def test_span_values(data_sheet, span):
    layout = Layout(name="x", header_row=4, fields=[FieldSpec(source="Customer", span=span)])
    assert apply_layout(data_sheet, layout).fields[0].span == span


def test_bad_span():
    with pytest.raises(ValidationError):
        FieldSpec(source="a", span="tiny")


@pytest.mark.parametrize("height", ["auto", "unlimited", 1, 3, 20, 50])
def test_height_values(data_sheet, height):
    layout = Layout(name="x", header_row=4, fields=[FieldSpec(source="Notes", height=height)])
    assert apply_layout(data_sheet, layout).fields[0].height == height


@pytest.mark.parametrize("height", [0, 51, "tall", 2.5])
def test_bad_height(height):
    with pytest.raises(ValidationError):
        FieldSpec.model_validate({"source": "a", "height": height})


def test_height_defaults_to_auto(data_sheet):
    # Layouts saved before heights existed have no "height" key.
    spec = FieldSpec.model_validate({"source": "Notes", "span": "full"})
    assert spec.height == "auto"
    assert all(f.height == "auto" for f in apply_layout(data_sheet, default_layout()).fields)


def test_highlight_columns_resolve_and_warn(data_sheet):
    layout = Layout(
        name="HL",
        header_row=4,
        highlight_columns=["Notes", "Nope"],
        keywords=[Keyword(text="urgent", color="#ffe066")],
    )
    result = apply_layout(data_sheet, layout)
    assert result.highlight_columns == ["Notes"]
    assert [k.text for k in result.keywords] == ["urgent"]
    assert "Highlight column “Nope” not found in this sheet." in result.warnings


def test_keyword_defaults_are_empty(data_sheet):
    layout = Layout(name="Plain", header_row=4)
    assert layout.highlight_columns == [] and layout.keywords == []
    result = apply_layout(data_sheet, layout)
    assert result.highlight_columns == [] and result.keywords == []


def test_keyword_validation():
    assert Keyword(text="  late fee ", color="#FFCC00") == Keyword(text="late fee", color="#ffcc00")
    for bad in ["ffcc00", "#fc0", "#ffcc0g", "red", ""]:
        with pytest.raises(ValidationError):
            Keyword(text="x", color=bad)
    with pytest.raises(ValidationError):
        Keyword(text="   ", color="#ffcc00")
    with pytest.raises(ValidationError):
        Keyword(text="x" * 201, color="#ffcc00")


def test_duplicate_keywords_are_dropped():
    layout = Layout(
        name="Dupes",
        keywords=[
            {"text": "Late Fee", "color": "#ffe066"},
            {"text": "late  fee", "color": "#a5d8ff"},
            {"text": "pay", "color": "#b2f2bb"},
        ],
    )
    assert [(k.text, k.color) for k in layout.keywords] == [("Late Fee", "#ffe066"), ("pay", "#b2f2bb")]


def test_too_many_keywords():
    with pytest.raises(ValidationError):
        Layout(name="Many", keywords=[{"text": f"k{i}", "color": "#ffe066"} for i in range(MAX_KEYWORDS + 1)])
