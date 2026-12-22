# SheetViewer

A small local tool for reading messy Excel sheets **one row at a time**.

It helps when a sheet is hard to read in Excel because:

- a cell holds a lot of text,
- there are many columns but you only care about a few,
- the header is not on row 1 (title rows, notes or blank rows come first).

You build a **layout** once for each kind of sheet: which row is the header, which columns to show, their labels, order and width, and which filters appear. Then you pick that layout whenever you open a file like it.

Everything runs on your own computer. Files are read by a local server at `127.0.0.1` and are never uploaded anywhere else.

## Requirements

- [uv](https://docs.astral.sh/uv/) (it installs a suitable Python for you)
- A web browser

Works on macOS and Windows (and Linux).

## Run

```bash
# from the project folder
uv run sheetviewer                     # starts the server; open the printed address in a browser
uv run sheetviewer path/to/file.xlsx   # starts with that file already loaded
uv run sheetviewer --browser           # also opens the app in your default browser
uv run sheetviewer --browser firefox   # ...or in a particular one: safari, firefox, chrome, edge
```

On Windows, use the same commands in PowerShell or Command Prompt, for example `uv run sheetviewer C:\Users\me\Desktop\report.xlsx`.

Options: `--port 9000` uses a different port (the default is 6789, or a free port if 6789 is busy), and `--browser [BROWSER]` opens the app in a browser automatically: your default browser, or `safari`, `firefox`, `chrome` or `edge` (Safari is macOS only). If that browser isn't installed, it opens your default browser instead. Without `--browser`, go to the address it prints (http://127.0.0.1:6789/ by default). Press Ctrl+C in the terminal to stop the server.

Supported files: `.xlsx`, `.xlsm`, `.xlsb`, `.xls`, `.ods`. The viewer shows the cached values of formulas.

## Using it

### Viewer

- **Open file…**, or drag a file onto the page.
- Choose a **Sheet** and a **Layout**. The built-in **All columns** layout shows every column, with row 1 as the header.
- **◀ Prev / Next ▶**, or the ▲▼ arrows on the row number (or ↑ ↓ while it has focus) to move straight to that row. A typed row number waits until you press **Go** (or Enter). The ← → keys also move between rows, and Home / End jump to the first or last row. The real **Excel row** number is shown on the right.
- **Show other columns** lists the columns the layout hides.
- The address bar keeps the layout, filters, unsaved highlights and row, so reloading the page keeps your place while the server is running.

### Settings panel

**Settings** (top right) opens and closes a panel beside the record. Changes show immediately.

- **Filters**: pick a column and a value. Rows must match every filter. Each value list only offers values that still exist under the other filters, with counts. **+ Add filter** adds a filter on any column, including hidden ones; ✕ removes it; **Clear all** resets the values.
- **Highlights**: add, recolor, edit or remove keywords (see [Highlighting keywords](#highlighting-keywords)). **Search in** picks the columns to search. If none are picked, adding a keyword picks all the columns on the page.
- **Save to layout** keeps the changes in the current layout: which columns have a filter (not the values you chose), the keywords and the columns to search. Until then they are temporary, and switching file, sheet or layout drops them. **Reset** goes back to what the layout has saved.

The built-in **All columns** layout can't be changed. Use **New layout** instead: the designer starts with your unsaved highlights, and with any filters whose columns it finds. **Edit layout** also starts with your unsaved changes.

While the panel is closed, a line under the row number shows the active filters and keywords.

### Layout designer (New layout / Edit layout)

1. Click the row that holds the column names. The designer guesses it for a new layout. Adjust "Data starts at row" and "Data ends at the first blank row" if needed. That second option leaves out totals and notes below the data.
2. Tick the fields to show. Give them labels, reorder them by dragging or with ↑ ↓, and pick a width: **1/4, 1/3, 1/2, 2/3, 3/4** or **Full** of the page row. Fields flow left to right and wrap, so four 1/4 fields share a row, as do a 1/3 and a 2/3 field. Also pick a height:
   - **Auto**: fits the text, up to about 20 lines, then scrolls inside the field.
   - **1, 3, 5, 10 or 20 lines**: always that tall, so fields stay in the same place from row to row; longer text scrolls inside. **1 line** cuts text off with "…" and shows the full text on hover.
   - **Unlimited**: shows all the text; the page scrolls instead. Tick **Filter** for the columns that should get a filter by default.
3. Optionally, highlight keywords (see below).
4. Check the preview, give the layout a name and **Save**.

Fields are matched by header text, so a layout keeps working when columns move. If a header is missing, the saved column letter is used, with a warning.

### Highlighting keywords

The designer's **Highlight keywords** box and the **Highlights** section of the settings panel hold a list of words or phrases. Type one and press Enter, or paste a list separated by commas or new lines. Each keyword gets its own background color; click its color square to change it, edit its text in place, or ✕ to remove it.

Tick the columns to search: **Highlight** in the designer, or **Search in** in the panel. In those columns every match is marked with its keyword's color, both on the page and under **Show other columns**.

Matching ignores case and counts partial matches: a keyword can be any part of a word, and the whole word is highlighted. So `confus` marks "Confusion", "confusing" and "unconfused", and `pay` marks "Pay" and "payment". Hyphenated words count as one word, so `alike` marks all of "look-alike" and "sound-alike". A phrase like `late fee` also matches "Late  Fee" or a line break between the words. When keywords overlap, the longer one wins.

## Where layouts are stored

Each layout is a JSON file you can back up or edit by hand:

- macOS: `~/Library/Application Support/SheetViewer/layouts/`
- Windows: `%LOCALAPPDATA%\SheetViewer\layouts\`
- Linux: `~/.local/share/SheetViewer/layouts/`

Set the `SHEETVIEWER_HOME` environment variable to use a different folder.

## Development

```bash
uv run pytest                                  # Python tests
node --test "src/sheetviewer/static/*.test.js" # filter/navigation logic tests
uv run python tests/make_fixtures.py           # writes demo files to tests/fixtures/
uv run sheetviewer tests/fixtures/messy.xlsx
```

Layout of the code:

- `src/sheetviewer/reader.py`: reads workbooks (python-calamine)
- `layout.py`: the layout model; applies a layout to a sheet
- `store.py`: layout JSON files
- `app.py`: FastAPI routes
- `cli.py`: the `sheetviewer` command
- `static/`: the page (plain HTML/CSS/JS, no build step). `navigator.js` holds the pure filter and navigation logic, and `settings.js` compares and saves the settings panel's changes.

## License

[GNU Affero General Public License v3.0](LICENSE) or any later version. See [LICENSE](LICENSE).

