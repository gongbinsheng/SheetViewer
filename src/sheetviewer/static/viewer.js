// Main page: open a file, pick a sheet and layout, filter, and step through rows.

import { api } from "./api.js";
import { openDesigner } from "./designer.js";
import { $, el, toast } from "./dom.js";
import { buildMatcher, cleanKeywords } from "./highlight.js";
import { createKeywordEditor } from "./keywords.js";
import {
  clampPosition,
  decodeState,
  encodeState,
  filterRows,
  indexHeaders,
  keepPosition,
  valueLabel,
  valueOptions,
} from "./navigator.js";
import { renderOthers, renderRecord } from "./record.js";
import { mergeIntoLayout, resetFilters, sameSettings } from "./settings.js";

const SEARCH_THRESHOLD = 100; // value lists longer than this get a search box
const LAST_LAYOUT_KEY = "sheetviewer.lastLayout";
const PANEL_KEY = "sheetviewer.panel"; // "open" | "closed"

const S = {
  allColumns: "All columns",
  file: null, // {file_id, filename, sheets}
  sheet: null,
  layouts: [],
  layoutName: null,
  view: null, // server ViewResponse
  headerIndex: new Map(),
  filters: [], // [{column, value|null}]
  filterSearch: [], // per-filter search text
  matching: [], // row indices that pass the filters
  pos: 0, // 1-based position within matching
  keywords: [], // [{text, color}], edited in the settings panel
  highlightColumns: [], // headers searched for keywords
  hl: null, // derived from the two above: {columns: Set<header>, matcher}
  panelOpen: false,
  designing: false,
};

let keywordEditor = null;

// ---------------------------------------------------------------- loading

async function refreshLayouts() {
  const data = await api.layouts();
  S.allColumns = data.all_columns;
  S.layouts = data.layouts;
  const sel = $("#layout-select");
  sel.replaceChildren(
    el("option", { value: S.allColumns, text: S.allColumns }),
    ...S.layouts.map((n) => el("option", { value: n, text: n })),
  );
  if (!S.layoutName || (S.layoutName !== S.allColumns && !S.layouts.includes(S.layoutName))) {
    const last = localStorage.getItem(LAST_LAYOUT_KEY);
    S.layoutName = last && S.layouts.includes(last) ? last : S.allColumns;
  }
  sel.value = S.layoutName;
  updateButtons();
}

async function layoutSheet(name) {
  if (!name || name === S.allColumns) return null;
  try {
    return (await api.getLayout(name)).sheet;
  } catch {
    return null;
  }
}

async function setFile(file, restore = null) {
  S.file = file;
  $("#file-name").textContent = file.filename;
  $("#file-name").title = file.filename;
  document.title = `${file.filename} — SheetViewer`;

  if (restore?.layout && (restore.layout === S.allColumns || S.layouts.includes(restore.layout))) {
    S.layoutName = restore.layout;
    $("#layout-select").value = S.layoutName;
  }

  const sheetSel = $("#sheet-select");
  sheetSel.replaceChildren(...file.sheets.map((s) => el("option", { value: s, text: s })));
  sheetSel.disabled = file.sheets.length < 2;
  let sheet = file.sheets[0];
  const preferred = restore?.sheet ?? (await layoutSheet(S.layoutName));
  if (preferred && file.sheets.includes(preferred)) sheet = preferred;
  S.sheet = sheet;
  sheetSel.value = sheet;

  $("#empty").hidden = true;
  await loadView(restore);
}

async function loadView(restore = null) {
  if (!S.file) return;
  let view;
  try {
    view = await api.view(S.file.file_id, S.sheet, { layout_name: S.layoutName });
  } catch (err) {
    if (err.status === 404 && /no longer open/.test(err.message)) return fileGone(err.message);
    toast(err.message);
    return;
  }
  S.view = view;
  S.headerIndex = indexHeaders(view.headers);
  S.keywords = cleanKeywords(restore?.highlights?.keywords ?? view.keywords);
  S.highlightColumns = (restore?.highlights?.columns ?? view.highlight_columns).filter((c) => S.headerIndex.has(c));
  S.hl = buildHighlighting();
  S.filters = (restore?.filters ?? view.filter_columns.map((c) => ({ column: c, value: null }))).filter((f) =>
    S.headerIndex.has(f.column),
  );
  S.filterSearch = S.filters.map(() => "");
  S.matching = filterRows(view.rows, S.filters, S.headerIndex);
  S.pos = clampPosition(restore?.pos ?? 1, S.matching.length);
  $("#navbar").hidden = false;
  renderAll();
}

function fileGone(message) {
  S.file = null;
  S.view = null;
  $("#navbar").hidden = true;
  $("#record").replaceChildren();
  $("#others").hidden = true;
  $("#no-rows").hidden = true;
  $("#warnings").hidden = true;
  $("#file-name").textContent = "";
  $("#empty").hidden = false;
  history.replaceState(null, "", location.pathname);
  renderPanel();
  updateButtons();
  toast(message);
}

async function openLocalFile(file) {
  try {
    toast(`Opening ${file.name}…`, "info");
    const info = await api.upload(file);
    await setFile(info);
    toast(`Opened ${info.filename}`, "info");
  } catch (err) {
    toast(err.message);
  }
}

// ---------------------------------------------------------------- rendering

function renderAll() {
  renderWarnings();
  renderPanel();
  renderFilters();
  renderHighlightSettings();
  renderSaveState();
  renderPager();
  renderCurrent();
  updateButtons();
  updateHash();
}

function renderWarnings() {
  const box = $("#warnings");
  const list = S.view?.warnings ?? [];
  box.replaceChildren(...list.map((w) => el("li", { text: w })));
  box.hidden = list.length === 0;
}

/** Show or hide the settings panel, and the summary line that stands in for it. */
function renderPanel() {
  const show = S.panelOpen && !!S.view;
  $("#panel").hidden = !show;
  $("#viewer").classList.toggle("with-panel", show);
  $("#panel-btn").setAttribute("aria-expanded", String(show));
  renderSummary();
}

/** With the panel closed: which filters and highlights are in effect. */
function renderSummary() {
  const box = $("#summary");
  const show = !S.panelOpen && !!S.view;
  const active = show ? S.filters.filter((f) => f.value !== null) : [];
  const keywords = show && S.hl ? cleanKeywords(S.keywords) : [];
  box.replaceChildren(
    ...(active.length ? [el("span", { class: "nav-label", text: "Filters" })] : []),
    ...active.map((f) => el("span", { class: "chip", text: `${f.column} = ${valueLabel(f.value)}` })),
    ...(keywords.length ? [el("span", { class: "nav-label", text: "Highlights" })] : []),
    ...keywords.map((k) => el("mark", { class: "kw", style: `--kw: ${k.color}`, text: k.text })),
  );
  box.hidden = box.childElementCount === 0;
}

function renderFilters() {
  const box = $("#filters");
  const headers = S.view.headers;
  box.replaceChildren(
    ...S.filters.map((f, i) => {
      const options = valueOptions(S.view.rows, S.filters, S.headerIndex, i);
      const chosen = f.value !== null ? options.find((o) => o.value === f.value.trim()) : null;
      const noMatch = f.value !== null && (!chosen || chosen.count === 0);

      const colSel = el(
        "select",
        { "aria-label": "Filter column", onchange: (e) => setFilterColumn(i, e.target.value) },
        headers.map((h) => el("option", { value: h, text: h })),
      );
      colSel.value = f.column;

      const query = S.filterSearch[i].toLowerCase();
      const shown = query ? options.filter((o) => valueLabel(o.value).toLowerCase().includes(query)) : options;
      const valSel = el(
        "select",
        { "aria-label": `Value for ${f.column}`, onchange: (e) => setFilterValue(i, e.target.value) },
        el("option", { value: "all", text: "(All)" }),
        shown.map((o) => el("option", { value: `v:${o.value}`, text: `${valueLabel(o.value)} (${o.count})` })),
      );
      if (f.value !== null && !shown.some((o) => o.value === f.value.trim())) {
        valSel.append(el("option", { value: `v:${f.value.trim()}`, text: `${valueLabel(f.value)} (0)` }));
      }
      valSel.value = f.value === null ? "all" : `v:${f.value.trim()}`;

      const search =
        options.length > SEARCH_THRESHOLD
          ? el("input", {
              type: "search",
              placeholder: `Search ${options.length}…`,
              value: S.filterSearch[i],
              oninput: (e) => {
                S.filterSearch[i] = e.target.value;
                renderFilters();
                const again = $("#filters").children[i]?.querySelector('input[type="search"]');
                if (again) {
                  again.focus();
                  again.setSelectionRange(again.value.length, again.value.length);
                }
              },
            })
          : null;

      return el(
        "div",
        { class: `filter${f.value !== null ? " active" : ""}${noMatch ? " no-match" : ""}` },
        colSel,
        el("button", {
          type: "button",
          class: "remove",
          title: "Remove filter",
          "aria-label": `Remove filter on ${f.column}`,
          text: "✕",
          onclick: () => removeFilter(i),
        }),
        search,
        valSel,
      );
    }),
  );
  $("#clear-filters").disabled = !S.filters.some((f) => f.value !== null);
}

/** The panel's highlight section: keyword chips and the columns to search. */
function renderHighlightSettings() {
  keywordEditor.render();
  const shown = new Set(S.view.fields.map((f) => f.header));
  const hidden = S.view.headers.filter((h) => !shown.has(h));
  const row = (header) =>
    el(
      "label",
      { class: "check" },
      el("input", {
        type: "checkbox",
        checked: S.highlightColumns.includes(header),
        onchange: (e) => {
          S.highlightColumns = S.highlightColumns.filter((c) => c !== header);
          if (e.target.checked) S.highlightColumns.push(header);
          highlightsChanged();
        },
      }),
      el("span", { class: "col-name", text: header, title: header }),
    );
  $("#p-cols").replaceChildren(
    ...[...shown].map(row),
    ...(hidden.length ? [el("div", { class: "col-group muted", text: "Not on the page" })] : []),
    ...hidden.map(row),
  );
  renderHighlightHint();
}

function renderHighlightHint() {
  const n = S.highlightColumns.length;
  $("#p-cols-summary").textContent = `Search in: ${n} of ${S.view.headers.length} columns`;
  const hint = $("#p-kw-hint");
  if (!S.keywords.length) hint.textContent = "Matches part of a word too (“confus” → confusion), any case.";
  else hint.textContent = n ? "" : "Nothing is searched yet. Tick columns under “Search in”.";
  hint.hidden = !hint.textContent;
}

function renderSaveState() {
  const changed = !sameSettings(currentSettings(), savedSettings());
  const builtIn = S.layoutName === S.allColumns;
  $("#p-save").disabled = !changed || builtIn;
  $("#p-save").title = builtIn
    ? `“${S.allColumns}” is built in and can't be changed`
    : `Keep these filters and highlights in “${S.layoutName}”. Chosen filter values are not saved.`;
  $("#p-reset").disabled = !changed;
  $("#p-status").textContent = !changed ? "" : builtIn ? "To keep these, use New layout." : "Changes not saved to the layout.";
}

function renderPager() {
  const total = S.matching.length;
  const all = S.view.rows.length;
  $("#pos-input").value = total ? String(S.pos) : "";
  $("#pos-input").max = String(Math.max(total, 1));
  $("#pos-input").disabled = total === 0;
  $("#pos-total").textContent = total === all ? `of ${total}` : `of ${total} (filtered from ${all})`;
  $("#prev").disabled = S.pos <= 1;
  $("#next").disabled = S.pos >= total;
  $("#go").disabled = total === 0;
}

function renderCurrent() {
  const view = S.view;
  const idx = S.matching[S.pos - 1];
  const noRows = $("#no-rows");
  if (idx === undefined) {
    $("#record").replaceChildren();
    $("#others").hidden = true;
    $("#excel-row").textContent = "";
    noRows.hidden = false;
    noRows.textContent = view.rows.length
      ? "No rows match these filters."
      : "This sheet has no data rows with this layout. Try another sheet or layout, or edit the layout's header row.";
    return;
  }
  noRows.hidden = true;
  const row = view.rows[idx];
  renderRecord($("#record"), view.fields, row, S.hl);
  $("#excel-row").textContent = `Excel row ${view.row_numbers[idx]}`;
  const count = renderOthers(
    $("#others-body"),
    view.headers,
    view.letters,
    view.fields.map((f) => f.index),
    row,
    S.hl,
  );
  $("#others").hidden = count === 0;
  $("#others-summary").textContent = `Show other columns (${count})`;
}

function updateButtons() {
  const hasFile = !!S.file;
  $("#new-layout-btn").disabled = !hasFile;
  $("#edit-layout-btn").disabled = !hasFile || S.layoutName === S.allColumns;
  $("#panel-btn").disabled = !S.view;
}

function updateHash() {
  if (!S.file) return;
  const hash = encodeState({
    file: S.file.file_id,
    sheet: S.sheet,
    layout: S.layoutName,
    filters: S.filters,
    highlights: sameSettings({ ...currentSettings(), filterColumns: [] }, { ...savedSettings(), filterColumns: [] })
      ? null
      : { keywords: cleanKeywords(S.keywords), columns: S.highlightColumns },
    pos: S.pos,
  });
  history.replaceState(null, "", `#${hash}`);
}

// ---------------------------------------------------------------- actions

function goTo(pos) {
  if (!S.view) return;
  S.pos = clampPosition(pos, S.matching.length);
  renderPager();
  renderCurrent();
  updateHash();
}

function currentSettings() {
  return {
    filterColumns: S.filters.map((f) => f.column),
    highlightColumns: S.highlightColumns,
    keywords: S.keywords,
  };
}

/** What the layout holds, for the columns this sheet has. */
function savedSettings() {
  return {
    filterColumns: S.view.filter_columns,
    highlightColumns: S.view.highlight_columns,
    keywords: S.view.keywords,
  };
}

function buildHighlighting() {
  const matcher = buildMatcher(S.keywords);
  return matcher && S.highlightColumns.length ? { columns: new Set(S.highlightColumns), matcher } : null;
}

function highlightsChanged() {
  S.hl = buildHighlighting();
  renderHighlightHint();
  renderSaveState();
  renderSummary();
  renderCurrent();
  updateHash();
}

function setHighlightColumns(columns) {
  S.highlightColumns = columns;
  renderHighlightSettings();
  highlightsChanged();
}

function keywordsChanged({ added }) {
  // Make a new keyword visible at once: with no columns chosen, search the ones on the page.
  if (added && !S.highlightColumns.length) setHighlightColumns([...new Set(S.view.fields.map((f) => f.header))]);
  else highlightsChanged();
}

function togglePanel() {
  S.panelOpen = !S.panelOpen;
  localStorage.setItem(PANEL_KEY, S.panelOpen ? "open" : "closed");
  renderPanel();
}

/** Write the panel's settings into the layout file, leaving the row and filter values alone. */
async function saveToLayout() {
  const { view, layoutName: name } = S;
  const settings = structuredClone(currentSettings());
  try {
    const layout = await api.getLayout(name);
    const saved = await api.saveLayout(name, mergeIntoLayout(layout, settings, view.headers), true);
    const here = (c) => view.headers.includes(c);
    view.filter_columns = saved.filter_columns.filter(here);
    view.highlight_columns = saved.highlight_columns.filter(here);
    view.keywords = saved.keywords;
  } catch (err) {
    toast(err.message);
    return;
  }
  toast(`Saved to layout “${name}”`, "info");
  if (S.view !== view) return; // another sheet or layout was opened meanwhile
  renderSaveState();
  updateHash();
}

function resetSettings() {
  const saved = savedSettings();
  S.keywords = cleanKeywords(saved.keywords);
  S.filters = resetFilters(S.filters, saved.filterColumns);
  S.filterSearch = S.filters.map(() => "");
  setHighlightColumns([...saved.highlightColumns]);
  filtersChanged();
}

function filtersChanged() {
  const prev = S.matching[S.pos - 1] ?? null;
  S.matching = filterRows(S.view.rows, S.filters, S.headerIndex);
  S.pos = keepPosition(prev, S.matching);
  renderFilters();
  renderSaveState();
  renderSummary();
  renderPager();
  renderCurrent();
  updateHash();
}

function setFilterColumn(i, column) {
  S.filters[i] = { column, value: null };
  S.filterSearch[i] = "";
  filtersChanged();
}

function setFilterValue(i, raw) {
  S.filters[i].value = raw === "all" ? null : raw.slice(2);
  filtersChanged();
}

function removeFilter(i) {
  S.filters.splice(i, 1);
  S.filterSearch.splice(i, 1);
  filtersChanged();
}

function addFilter() {
  if (!S.view) return;
  const used = new Set(S.filters.map((f) => f.column));
  const fieldHeaders = S.view.fields.map((f) => f.header);
  const column =
    fieldHeaders.find((h) => !used.has(h)) ?? S.view.headers.find((h) => !used.has(h)) ?? S.view.headers[0];
  if (!column) return;
  S.filters.push({ column, value: null });
  S.filterSearch.push("");
  filtersChanged();
}

function clearFilters() {
  S.filters.forEach((f) => (f.value = null));
  filtersChanged();
}

async function startDesigner(editName) {
  if (!S.file) return;
  // Take unsaved panel changes along, so the designer shows what the page shows.
  const settings = S.view ? structuredClone(currentSettings()) : null;
  const unsaved = settings && !sameSettings(settings, savedSettings()) ? settings : null;
  let layout = null;
  if (editName) {
    try {
      layout = await api.getLayout(editName);
      if (unsaved) layout = mergeIntoLayout(layout, unsaved, S.view.headers);
    } catch (err) {
      toast(err.message);
      return;
    }
  }
  S.designing = true;
  $("#viewer").hidden = true;
  $("#designer").hidden = false;
  setTopbarEnabled(false);
  openDesigner({
    file: S.file,
    sheet: S.sheet,
    layout,
    seed: layout ? null : unsaved,
    existing: S.layouts,
    onDone: async (result) => {
      S.designing = false;
      $("#designer").hidden = true;
      $("#viewer").hidden = false;
      setTopbarEnabled(true);
      if (result?.saved) S.layoutName = result.saved;
      if (result?.deleted && S.layoutName === result.deleted) S.layoutName = S.allColumns;
      if (result) {
        localStorage.setItem(LAST_LAYOUT_KEY, S.layoutName);
        await refreshLayouts();
        await loadView();
        toast(result.saved ? `Saved layout “${result.saved}”` : `Deleted layout “${result.deleted}”`, "info");
      }
    },
  });
}

function setTopbarEnabled(on) {
  for (const id of ["#open-btn", "#sheet-select", "#layout-select", "#edit-layout-btn", "#new-layout-btn", "#panel-btn"]) {
    $(id).disabled = !on;
  }
  if (on) {
    $("#sheet-select").disabled = !S.file || S.file.sheets.length < 2;
    updateButtons();
  }
}

// ---------------------------------------------------------------- wiring

function wire() {
  $("#open-btn").addEventListener("click", () => $("#file-input").click());
  $("#file-input").addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) openLocalFile(file);
  });

  $("#sheet-select").addEventListener("change", async (e) => {
    S.sheet = e.target.value;
    await loadView();
  });

  $("#layout-select").addEventListener("change", async (e) => {
    S.layoutName = e.target.value;
    localStorage.setItem(LAST_LAYOUT_KEY, S.layoutName);
    updateButtons();
    const sheet = await layoutSheet(S.layoutName);
    if (S.file && sheet && S.file.sheets.includes(sheet) && sheet !== S.sheet) {
      S.sheet = sheet;
      $("#sheet-select").value = sheet;
    }
    await loadView();
  });

  $("#edit-layout-btn").addEventListener("click", () => startDesigner(S.layoutName));
  $("#new-layout-btn").addEventListener("click", () => startDesigner(null));

  const narrow = window.matchMedia("(max-width: 900px)").matches;
  S.panelOpen = (localStorage.getItem(PANEL_KEY) ?? (narrow ? "closed" : "open")) === "open";
  $("#panel-btn").addEventListener("click", togglePanel);
  $("#p-save").addEventListener("click", saveToLayout);
  $("#p-reset").addEventListener("click", resetSettings);
  $("#p-cols-all").addEventListener("click", () => setHighlightColumns([...S.view.headers]));
  $("#p-cols-none").addEventListener("click", () => setHighlightColumns([]));
  keywordEditor = createKeywordEditor({
    input: $("#p-kw-input"),
    addButton: $("#p-kw-add"),
    list: $("#p-kw-list"),
    count: $("#p-kw-count"),
    getKeywords: () => (S.view ? S.keywords : null),
    onChange: keywordsChanged,
  });

  $("#add-filter").addEventListener("click", addFilter);
  $("#clear-filters").addEventListener("click", clearFilters);
  $("#prev").addEventListener("click", () => goTo(S.pos - 1));
  $("#next").addEventListener("click", () => goTo(S.pos + 1));
  $("#pager").addEventListener("submit", (e) => {
    e.preventDefault();
    goTo($("#pos-input").value);
  });

  // The ▲▼ spinner and the ↑ ↓ keys step the row number and jump there at once.
  // A typed number waits for Go (or Enter). Both change the value through the
  // same `input` event, so remember whether a step gesture is in progress.
  const posInput = $("#pos-input");
  let stepping = false;
  const stopStepping = () => (stepping = false);
  posInput.addEventListener("pointerdown", () => (stepping = true));
  posInput.addEventListener("keydown", (e) => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") stepping = true;
  });
  window.addEventListener("pointerup", stopStepping);
  window.addEventListener("pointercancel", stopStepping);
  posInput.addEventListener("keyup", stopStepping);
  posInput.addEventListener("blur", stopStepping);
  posInput.addEventListener("input", () => {
    if (stepping && posInput.value !== "") goTo(posInput.value);
  });

  document.addEventListener("keydown", (e) => {
    if (S.designing || !S.view || e.altKey || e.ctrlKey || e.metaKey) return;
    const tag = e.target?.tagName;
    // Arrow keys do nothing in a checkbox, so they can still change rows there.
    if ((tag === "INPUT" && e.target.type !== "checkbox") || tag === "SELECT" || tag === "TEXTAREA" || e.target?.isContentEditable) return;
    if (e.key === "ArrowLeft") goTo(S.pos - 1);
    else if (e.key === "ArrowRight") goTo(S.pos + 1);
    else if (e.key === "Home") goTo(1);
    else if (e.key === "End") goTo(S.matching.length);
    else return;
    e.preventDefault();
  });

  // Drag and drop a file anywhere. Once a file is dragged over the window, the
  // full-page overlay takes pointer events, so it is the drop target wherever
  // the file is released, and leaving the overlay means leaving the window.
  const overlay = $("#drop-overlay");
  const hasFiles = (e) => {
    const dt = e.dataTransfer;
    if (!dt) return false;
    if ([...dt.types].includes("Files")) return true;
    return [...(dt.items ?? [])].some((item) => item.kind === "file");
  };
  // Browsers send dragover continuously while a drag is over the page, so if
  // they stop (drag cancelled without a dragleave), hide the overlay anyway.
  let overlayTimer = 0;
  const hideOverlay = () => {
    clearTimeout(overlayTimer);
    overlay.hidden = true;
  };
  const acceptFileDrag = (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (S.designing) {
      e.dataTransfer.dropEffect = "none";
      return;
    }
    e.dataTransfer.dropEffect = "copy";
    overlay.hidden = false;
    clearTimeout(overlayTimer);
    overlayTimer = setTimeout(hideOverlay, 500);
  };
  window.addEventListener("dragenter", acceptFileDrag);
  window.addEventListener("dragover", acceptFileDrag);
  overlay.addEventListener("dragleave", hideOverlay);
  window.addEventListener("dragend", hideOverlay);
  window.addEventListener("drop", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    hideOverlay();
    if (S.designing) return;
    const file = e.dataTransfer.files?.[0];
    if (file) openLocalFile(file);
  });

  // Keep the sticky nav bar right under the (possibly wrapping) top bar.
  const topbar = $(".topbar");
  new ResizeObserver(() =>
    document.documentElement.style.setProperty("--topbar-h", `${topbar.offsetHeight}px`),
  ).observe(topbar);
}

async function init() {
  wire();
  let session;
  try {
    session = await api.session();
    await refreshLayouts();
  } catch (err) {
    toast(err.message);
    return;
  }
  const restore = decodeState(location.hash);
  let file = null;
  if (restore.file) {
    try {
      file = await api.fileInfo(restore.file);
    } catch {
      file = null;
    }
  }
  if (file) return setFile(file, restore);
  if (session.initial) return setFile(session.initial);
  history.replaceState(null, "", location.pathname);
}

init();
