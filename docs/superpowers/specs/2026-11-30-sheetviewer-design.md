# SheetViewer: plan

## Context

Some Excel sheets are hard to read in Microsoft Excel:
- a cell holds too much text,
- there are too many columns when only a few matter,
- the header is not on row 1 (title rows, notes or blank rows come first).

You want your own read-only viewer that runs on Windows and Mac. It shows **one data row per page**, as a form of label/value fields, with navigation across the top:
- **one or more filters**, each a column dropdown plus a dropdown of that column's unique values, which narrow the rows to the ones that match,
- `◀ Prev [row #] of N Next ▶ [Go]` to step through rows or jump to one.

Sheets differ, so each kind of sheet gets a **layout**: which row is the header, which columns appear on the page and in what order, how each field is shown, and which filter columns appear by default. You build a layout once in a simple designer, save it under a name, and pick it when you open a file.

**Decided in conversation:**
- Layouts are created in a designer and chosen by hand when a file is opened (no automatic matching).
- The tool is for you only, so running from source is fine.
- It is a local web app: a Python server plus a browser page.
- The one-row page is the only view; there is no table view.
- Filters narrow the rows. Picking a value keeps only the matching rows, Prev/Next and the counter cover just those rows, and "(All)" clears that filter.
- There can be several filters at once.

The repo is empty (only an AGPL LICENSE), so everything below is new.

## Approaches considered

| Approach | Trade-off | Status |
|---|---|---|
| **Local web app** (FastAPI + browser page) | Long text and form layouts are easy in HTML. Two parts: you start a server, then use a browser tab. | **Chosen** |
| Python desktop app (PySide6) | Native window, one process, but the widgets look plainer. | Not chosen |
| Single HTML file using SheetJS | Nothing to install, but layouts live in browser storage and large files are slow. | Not chosen |

## Goals / non-goals

- **Goals:**
  - Open .xlsx/.xlsm/.xls on Mac and Windows.
  - Pick any row as the header.
  - Choose, rename and order the fields shown on the page.
  - Show long cell text in full and readable.
  - Show one row per page, with multiple filters and Prev/number/Next/Go navigation.
  - Save named layouts and reuse them.
- **Non-goals (v1):** a multi-row table view; editing or saving back to Excel; formulas (the cached values are shown); charts, images, formatting and colors; multi-row headers; matching layouts to files automatically; packaged installers.
- **Anti-goal:** a viewer that is slower or clumsier than opening the file in Excel. Opening a file with a layout takes two clicks, and moving between rows feels instant.

## Stack (my calls)

- **Python 3.11+, managed with `uv`.** Run with `uv run sheetviewer [file.xlsx]`.
- **FastAPI + uvicorn** for the local server, bound to `127.0.0.1` only.
- **python-calamine** to read workbooks. It is fast, reads .xlsx/.xlsm/.xls/.ods, and returns cached values.
- **pydantic** for the layout model, and **platformdirs** for where layouts are stored.
- **Frontend: plain HTML/CSS/JS modules, with no build step and no grid library.** The record page is a simple form. The designer's raw preview is a plain `<table>` of the first 200 rows.
- **Dev tools:** pytest, httpx (for FastAPI's TestClient), and openpyxl, which is used only to generate test workbooks.

## Layout model

Layouts are stored one per file as `<layouts_dir>/<slug>.json`. The folder is `~/Library/Application Support/SheetViewer/layouts/` on Mac and `%APPDATA%\SheetViewer\layouts\` on Windows (from platformdirs).

```json
{
  "name": "Weekly Sales",
  "sheet": "Data",                 // optional; null = first sheet / user choice
  "header_row": 4,                 // 1-based Excel row number
  "data_start_row": 5,             // default header_row + 1
  "stop_at_blank_row": true,       // stop at first fully blank row (skips footer totals/notes)
  "filter_columns": ["Customer", "Status"],  // filters shown by default (more can be added in the viewer)
  "fields": [
    { "source": "Order ID", "letter": "B", "label": "Order",    "span": "half" },
    { "source": "Customer", "letter": "C", "label": "Customer", "span": "half" },
    { "source": "Notes",    "letter": "H", "label": "Notes",    "span": "full" }
  ]
}
```

- **How fields are found:** first by header text (`source`), so the layout still works if the columns move. If no header matches, it falls back to the column `letter`. Fields it cannot find are shown as a warning, not an error.
- **Header clean-up:** blank header cells become `Column H`, and a repeated name becomes `Name (2)`.
- **`span`:** `half` places two short fields side by side, and `full` takes the whole width. Text is always shown in full, with line breaks kept and wrapped. A field over about 20 lines gets its own scroll box, so it can't push everything else off the screen.
- A **"Show other columns"** toggle at the bottom of the page lists the columns the layout hides, so nothing is out of reach.

## Record page (viewer)

```
[Open file…] sales_w48.xlsx  Sheet:[Data ▾]  Layout:[Weekly Sales ▾ | All columns]  [Edit layout] [New layout]
──────────────────────────────────────────────────────────────────────────────────────────────
Filters:  [Customer ▾] = [Acme Co (12) ▾] ✕    [Status ▾] = [Shipped (5) ▾] ✕    [+ Add filter]   [Clear all]
          ◀ Prev   [ 3 ] of 5   Next ▶   [Go]                                         Excel row 17
──────────────────────────────────────────────────────────────────────────────────────────────
 Order     10231                           Customer   Acme Co
 Status    Shipped                         Date       2026-11-02
 Notes
   Customer asked for a split shipment because the warehouse in Dallas
   could not fill the full order... (full text, wrapped)

 ▸ Show other columns (37)
```

- **Filters:** the page opens with one filter for each of the layout's `filter_columns`. `+ Add filter` adds another and `✕` removes one. Each filter's column dropdown lists every header, including columns the layout hides.
- **Combining filters (my call):** a row must match every filter (AND), and each filter picks one value. Picking several values in one filter (OR) can be added later.
- **Value dropdown:** `(All)` first, then the column's unique values in order of first appearance, each with its count. Blank cells show as `(blank)`. If a column has more than about 500 unique values, the dropdown includes a type-to-search box.
- **Filters narrow each other (my call):** each value dropdown lists only the values that still have rows under the *other* active filters, and its counts reflect them. So after Customer = Acme, the Status dropdown shows only Acme's statuses. A filter whose chosen value no longer matches anything is shown in red with 0 rows rather than being cleared silently.
- **When filters change:** you go back to position 1, unless the row you were on still matches, in which case you stay on it.
- **Counter:** the position within the current rows, filtered or not, e.g. `3 of 12`. You can type a number and press Enter or click Go to jump. Out-of-range numbers are clamped. The real Excel row number is always shown so you can find the row in Excel.
- **Keyboard:** ← / → for Prev/Next, and Enter in the number box for Go.
- **Address bar:** the layout, all filters and the position are kept in the URL hash (`#layout=…&f=Customer:Acme%20Co&f=Status:Shipped&pos=…`), so a page reload stays on the same row.
- **Opening files:** you can drag and drop a file anywhere on the page to open it.
- **"All columns"** is a built-in layout for files that don't have one yet: header on row 1, every column shown.

## Designer

It opens from "New layout" or "Edit layout" when a file is loaded.

1. **Raw grid:** the first 200 rows, with Excel row numbers and column letters. Click a row number to set it as the header. There is an optional "data ends at first blank row" toggle.
2. **Field list:** every header from that row, each with a checkbox, a label you can edit, drag to reorder, and a half/full width toggle. There are "select all/none" buttons and a filter box, since sheets can have 40+ columns. You also tick which columns get a default filter here; the order you tick them is the order they appear.
3. **Live preview:** the first data row, drawn exactly as the record page will draw it, with Prev/Next to check a few rows.
4. **Save as…** name. Overwriting an existing name asks for confirmation inside the page, not with a browser alert.

## API

| Method & path | Purpose |
|---|---|
| `POST /api/files` (multipart upload) | Parse the upload and return `{file_id, filename, sheets[]}` |
| `POST /api/files/open?path=…` | Same, for a local path. The CLI argument uses this. |
| `GET /api/files/{id}/sheets/{sheet}/raw?limit=200` | Raw grid for the designer |
| `POST /api/files/{id}/sheets/{sheet}/view` with body `{layout_name}` or `{layout}` | Apply the layout and return `{headers, fields, rows, row_numbers, warnings}`. `rows` holds every header's value, so the dropdown and "Show other columns" work. |

Layout CRUD uses `GET /api/layouts` plus `GET`, `PUT` and `DELETE` on `/api/layouts/{name}`.

**My call:** the server sends every data row once, when the layout is applied. The browser then filters, builds the unique-value lists and moves between rows in memory, so navigation is instant. Sheets up to a few hundred thousand cells are fine this way. If huge files turn out to be slow, paging can be added later.

## Project structure

```
pyproject.toml                  # version 0.1.0, script entry: sheetviewer = sheetviewer.cli:main
src/sheetviewer/
  cli.py      # args (optional file path, --port); start uvicorn on a free port; open the browser with webbrowser
  app.py      # FastAPI app, API routes, serves static/
  reader.py   # open a workbook with calamine → sheet names and raw rows; normalize values (dates → ISO, 3.0 → 3, None → "")
  layout.py   # pydantic Layout/FieldSpec; build_headers(); apply_layout(rows, layout) → result + warnings
  store.py    # list/get/save/delete layouts as JSON in the platformdirs folder; slugify names
  cache.py    # in-memory file_id → parsed workbook (nothing is written next to the source file)
  static/
    index.html, style.css
    api.js        # fetch wrappers
    navigator.js  # pure functions: apply AND filters, unique values with counts under the other filters, clamp/keep position
    navigator.test.js  # run with `node --test` (Node's built-in test runner, no npm packages)
    viewer.js     # top bar, record page, Show other columns, keyboard, URL hash
    designer.js   # raw grid, header pick, field list, preview, save
tests/
  conftest.py   # builds sample workbooks with openpyxl: header on row 4, a 5,000-character cell, 40 columns,
                # duplicate/blank headers, a repeated Customer column, footer notes after a blank row, an .xls copy
  test_reader.py, test_layout.py, test_store.py, test_api.py
docs/superpowers/specs/2026-11-30-sheetviewer-design.md   # this design, written up
```

## Build order

1. Scaffold the `pyproject.toml` (uv, version 0.1.0), the package skeleton and the CLI. `uv run sheetviewer` opens a blank page.
2. `reader.py` + tests: sheet names, raw rows, value normalization, and .xls support.
3. `layout.py` + tests: header row, blank/duplicate header names, field lookup by name with letter fallback, data start and stopping at a blank row, warnings.
4. `store.py` + tests, using a `SHEETVIEWER_HOME` env override pointed at a temp dir.
5. `app.py` routes + `test_api.py` (TestClient: upload a fixture, save a layout, view).
6. `navigator.js` + `node --test` tests: AND filtering, values narrowed by the other filters, counts, position kept or reset, `(blank)` handling.
7. Record page: open or drag a file, sheet and layout pickers, form rendering, the filter bar (add/remove/clear), Prev/number/Next/Go, keyboard, URL hash, Show other columns.
8. Designer: raw grid → header pick → field list and default filters → live preview → save.
9. `sheetviewer path/to/file.xlsx` opens the file directly. Write the README with run instructions for Mac and Windows.

Following your global CLAUDE.md, every code commit bumps the `pyproject.toml` version: patch for fixes, minor for features. Nothing is committed unless you ask.

## Left to the builder

Exact CSS and styling. Merged header cells: if calamine exposes merged ranges, fill them forward; otherwise they show as `Column X`. Port choice (8765, or a free port if it is taken).

## Verification

- `uv run pytest`: reader, layout, store and API tests pass against the generated fixtures.
- `node --test src/sheetviewer/static/`: navigator tests pass.
- Manual end-to-end in Chrome via the claude-in-chrome tools:
  1. `uv run sheetviewer tests/fixtures/messy.xlsx` opens with the "All columns" layout, showing row 1 of N.
  2. New layout → click row 4 as the header → keep 4 of the 40 columns, rename one, make Notes full width, tick Customer and Status as default filters → preview → save as "Messy".
  3. Choose "Messy": the page shows only the 4 fields, and the 5,000-character note is readable in its scroll box.
  4. Next/Prev and ←/→ move between rows. Type 7 and press Go: it lands on 7 of N and shows the correct Excel row number.
  5. Set Customer = a repeated value: the counter shows `1 of k`, and Next stops at k. The Status dropdown now lists only that customer's statuses with counts. Set Status too: the counter drops to `1 of j`. Add a third filter on a hidden column, then remove it with ✕. "Clear all" restores N.
  6. Reload the page: the same layout, all filters and the row are restored from the URL hash.
  7. Check that the layout JSON exists in the platformdirs folder.
- Windows: run `uv run sheetviewer` and repeat steps 2–5 once. The code has no OS-specific paths (it uses platformdirs and pathlib).
