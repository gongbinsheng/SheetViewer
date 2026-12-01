// Layout designer: pick the header row, choose and arrange fields, preview, save.

import { api } from "./api.js";
import { $, debounce, el, toast } from "./dom.js";
import { buildMatcher, keywordKey, nextColor, splitKeywordInput } from "./highlight.js";
import { HEIGHT_CHOICES, SPAN_CHOICES, normalizeHeight, renderRecord } from "./record.js";

const RAW_LIMIT = 200;

let D = null; // current designer session
let wired = false;

/** Guess the header row: the first row (of the first 30) that is at least 60% as full as the fullest row. */
export function guessHeaderRow(rows) {
  const sample = rows.slice(0, 30);
  const counts = sample.map((r) => r.filter((c) => c.trim()).length);
  const max = Math.max(0, ...counts);
  if (max === 0) return 1;
  const i = counts.findIndex((c) => c >= max * 0.6);
  return i + 1;
}

/**
 * @param {{file, sheet, layout: object|null, existing: string[], onDone: (result) => void}} opts
 *   onDone receives {saved: name} | {deleted: name} | null (cancelled)
 */
export async function openDesigner({ file, sheet, layout, onDone }) {
  if (!wired) wire();
  D = {
    file,
    sheet,
    original: layout,
    onDone,
    raw: null,
    headerRow: layout?.header_row ?? 1,
    dataStart: layout?.data_start_row ?? null,
    stopBlank: layout?.stop_at_blank_row ?? true,
    items: [],
    filterColumns: [],
    highlightColumns: [],
    keywords: (layout?.keywords ?? []).map((k) => ({ text: k.text, color: k.color })),
    preview: null,
    previewPos: 1,
    dragIndex: null,
    seq: 0,
  };
  $("#d-title").textContent = layout ? `Edit layout “${layout.name}”` : "New layout";
  $("#d-name").value = layout?.name ?? "";
  $("#d-delete").hidden = !layout;
  $("#d-field-search").value = "";
  $("#d-kw-input").value = "";
  renderKeywords();
  hideConfirm();
  $("#d-raw").replaceChildren();
  $("#d-fields").replaceChildren();
  $("#d-preview").replaceChildren();

  try {
    D.raw = await api.raw(file.file_id, sheet, RAW_LIMIT);
  } catch (err) {
    toast(err.message);
    return finish(null);
  }
  if (!layout) D.headerRow = guessHeaderRow(D.raw.rows);
  syncRowInputs();
  buildRawTable();
  await refreshPreview({ fromLayout: layout });
  const headerTr = $("#d-raw").querySelector("tr.is-header");
  headerTr?.scrollIntoView({ block: "center" });
  if (!layout) $("#d-name").focus();
}

function finish(result) {
  const done = D?.onDone;
  D = null;
  done?.(result);
}

// ---------------------------------------------------------------- data

async function refreshPreview({ fromLayout = null } = {}) {
  const seq = ++D.seq;
  const body = {
    name: "preview",
    header_row: D.headerRow,
    data_start_row: D.dataStart,
    stop_at_blank_row: D.stopBlank,
    fields: [],
    filter_columns: [],
  };
  let res;
  try {
    res = await api.view(D.file.file_id, D.sheet, { layout: body });
  } catch (err) {
    toast(err.message);
    return;
  }
  if (!D || seq !== D.seq) return; // a newer request superseded this one

  const sameHeaders =
    D.preview && D.preview.headers.length === res.headers.length && D.preview.headers.every((h, i) => h === res.headers[i]);
  D.preview = res;

  if (fromLayout) {
    const byHeader = new Map(res.fields.map((f) => [f.header, f]));
    const used = new Set();
    const items = [];
    for (const spec of fromLayout.fields) {
      let f = byHeader.get(spec.source);
      if (!f && spec.letter) f = res.fields.find((x) => x.letter === spec.letter);
      if (!f || used.has(f.header)) continue;
      used.add(f.header);
      items.push(item(f, true, spec.label && spec.label !== f.header ? spec.label : "", spec.span, spec.height));
    }
    // A layout with no fields shows every column.
    const showRest = fromLayout.fields.length === 0;
    for (const f of res.fields) if (!used.has(f.header)) items.push(item(f, showRest, "", f.span));
    D.items = items;
    D.filterColumns = fromLayout.filter_columns.filter((c) => res.headers.includes(c));
    D.highlightColumns = (fromLayout.highlight_columns ?? []).filter((c) => res.headers.includes(c));
  } else if (!sameHeaders) {
    D.items = res.fields.map((f) => item(f, true, "", f.span));
    D.filterColumns = D.filterColumns.filter((c) => res.headers.includes(c));
    D.highlightColumns = D.highlightColumns.filter((c) => res.headers.includes(c));
  }
  D.previewPos = 1;
  updateRawClasses();
  renderKeywordHint();
  renderFields();
  renderPreview();
}

const refreshPreviewSoon = debounce(() => D && refreshPreview(), 250);

function item(f, show, label, span, height = "auto") {
  return { header: f.header, letter: f.letter, index: f.index, show, label, span: span || "half", height: normalizeHeight(height) };
}

function buildLayout(name) {
  return {
    name,
    sheet: D.sheet,
    header_row: D.headerRow,
    data_start_row: D.dataStart,
    stop_at_blank_row: D.stopBlank,
    filter_columns: D.filterColumns,
    highlight_columns: D.highlightColumns,
    keywords: D.keywords.map((k) => ({ text: k.text.trim(), color: k.color })).filter((k) => k.text),
    fields: D.items
      .filter((it) => it.show)
      .map((it) => {
        const label = it.label.trim();
        return {
          source: it.header,
          letter: it.letter,
          label: label && label !== it.header ? label : null,
          span: it.span,
          height: normalizeHeight(it.height),
        };
      }),
  };
}

// ---------------------------------------------------------------- raw grid

function buildRawTable() {
  const { rows, letters, total_rows: total } = D.raw;
  const table = $("#d-raw");
  const head = el("thead", {}, el("tr", {}, el("th", { class: "rownum", text: "" }), letters.map((l) => el("th", { text: l }))));
  const body = el(
    "tbody",
    {},
    rows.map((r, i) =>
      el(
        "tr",
        { dataset: { row: String(i + 1) }, title: `Row ${i + 1} — click to use as the header row` },
        el("th", { class: "rownum", text: String(i + 1) }),
        r.map((c) => el("td", { text: c, title: c.length > 20 ? c.slice(0, 500) : null })),
      ),
    ),
  );
  table.replaceChildren(head, body);
  $("#d-raw-note").textContent =
    total > rows.length ? `Showing the first ${rows.length} of ${total} rows.` : `${total} rows.`;
}

function updateRawClasses() {
  const start = D.dataStart ?? D.headerRow + 1;
  const nums = D.preview?.row_numbers ?? [];
  const last = nums.length ? nums[nums.length - 1] : start - 1;
  for (const tr of $("#d-raw").tBodies[0]?.rows ?? []) {
    const n = Number(tr.dataset.row);
    tr.classList.toggle("is-header", n === D.headerRow);
    tr.classList.toggle("is-before", n !== D.headerRow && (n < start || n > last));
  }
}

function syncRowInputs() {
  $("#d-header-row").value = String(D.headerRow);
  $("#d-data-start").value = String(D.dataStart ?? D.headerRow + 1);
  $("#d-stop-blank").checked = D.stopBlank;
}

function setHeaderRow(n) {
  if (!Number.isInteger(n) || n < 1) return;
  D.headerRow = n;
  D.dataStart = null;
  syncRowInputs();
  updateRawClasses();
  refreshPreviewSoon();
}

// ---------------------------------------------------------------- field list

function renderFields() {
  const query = $("#d-field-search").value.trim().toLowerCase();
  const list = $("#d-fields");
  list.replaceChildren(
    ...D.items.map((it, i) => {
      const filterOn = D.filterColumns.includes(it.header);
      const highlightOn = D.highlightColumns.includes(it.header);
      const spanSel = el(
        "select",
        {
          class: "f-span",
          title: "Width on the page",
          onchange: (e) => {
            it.span = e.target.value;
            renderPreview();
          },
        },
        SPAN_CHOICES.map(([value, text]) => el("option", { value, text })),
      );
      spanSel.value = it.span;
      const heightSel = el(
        "select",
        {
          class: "f-height",
          title: "Height on the page: Auto fits the text (scrolls after ~20 lines), N lines is fixed, Unlimited shows everything",
          "aria-label": `Height of ${it.header}`,
          onchange: (e) => {
            it.height = normalizeHeight(e.target.value);
            renderPreview();
          },
        },
        HEIGHT_CHOICES.map(([value, text]) => el("option", { value, text })),
      );
      heightSel.value = String(it.height);
      const li = el(
        "li",
        {
          class: `field-item${it.show ? "" : " off"}`,
          draggable: "true",
          hidden: Boolean(query) && !`${it.header} ${it.label} ${it.letter}`.toLowerCase().includes(query),
          dataset: { index: String(i) },
        },
        el("span", { class: "f-handle", title: "Drag to reorder", text: "⠇⠇" }),
        el("input", {
          type: "checkbox",
          checked: it.show,
          title: "Show on the page",
          "aria-label": `Show ${it.header}`,
          onchange: (e) => {
            it.show = e.target.checked;
            li.classList.toggle("off", !it.show);
            updateCount();
            renderPreview();
          },
        }),
        el("span", { class: "f-letter", text: it.letter }),
        el("span", { class: "f-header", text: it.header, title: it.header }),
        el("input", {
          type: "text",
          class: "f-label",
          value: it.label,
          placeholder: "Label",
          title: "Label shown on the page (optional)",
          "aria-label": `Label for ${it.header}`,
          oninput: (e) => {
            it.label = e.target.value;
            renderPreview();
          },
        }),
        spanSel,
        heightSel,
        el(
          "span",
          { class: "f-ticks" },
          el(
            "label",
            { class: `f-filter${filterOn ? " on" : ""}`, title: "Show a filter for this column when the layout opens" },
            el("input", { type: "checkbox", checked: filterOn, onchange: (e) => toggleFilter(it.header, e.target.checked) }),
            filterOn ? `Filter ${D.filterColumns.indexOf(it.header) + 1}` : "Filter",
          ),
          el(
            "label",
            { class: `f-hl${highlightOn ? " on" : ""}`, title: "Highlight keywords in this column" },
            el("input", {
              type: "checkbox",
              checked: highlightOn,
              "aria-label": `Highlight keywords in ${it.header}`,
              onchange: (e) => toggleHighlight(it.header, e.target.checked),
            }),
            "Highlight",
          ),
        ),
        el(
          "span",
          { class: "f-move" },
          el("button", { type: "button", title: "Move up", text: "↑", disabled: i === 0, onclick: () => move(i, i - 1) }),
          el("button", { type: "button", title: "Move down", text: "↓", disabled: i === D.items.length - 1, onclick: () => move(i, i + 2) }),
        ),
      );
      li.addEventListener("dragstart", (e) => {
        if (e.target.closest("input, select, button")) return;
        D.dragIndex = i;
        li.classList.add("dragging");
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", it.header);
      });
      li.addEventListener("dragend", () => {
        D.dragIndex = null;
        li.classList.remove("dragging");
        list.querySelectorAll(".drop-before").forEach((n) => n.classList.remove("drop-before"));
      });
      li.addEventListener("dragover", (e) => {
        if (D.dragIndex === null) return;
        e.preventDefault();
        list.querySelectorAll(".drop-before").forEach((n) => n.classList.remove("drop-before"));
        li.classList.add("drop-before");
      });
      li.addEventListener("drop", (e) => {
        if (D.dragIndex === null) return;
        e.preventDefault();
        move(D.dragIndex, i);
      });
      return li;
    }),
  );
  updateCount();
}

/** Move item `from` so it sits before the item currently at `before`. */
function move(from, before) {
  if (from === before || from + 1 === before) return;
  const [it] = D.items.splice(from, 1);
  D.items.splice(before > from ? before - 1 : before, 0, it);
  renderFields();
  renderPreview();
}

function toggleFilter(header, on) {
  D.filterColumns = D.filterColumns.filter((c) => c !== header);
  if (on) D.filterColumns.push(header);
  renderFields();
}

function toggleHighlight(header, on) {
  D.highlightColumns = D.highlightColumns.filter((c) => c !== header);
  if (on) D.highlightColumns.push(header);
  renderFields();
  renderKeywordHint();
  renderPreview();
}

// ---------------------------------------------------------------- keywords

/** Add keywords from typed or pasted text (comma or line separated); skip blanks and repeats. */
function addKeywords(text) {
  const have = new Set(D.keywords.map((k) => keywordKey(k.text)));
  let added = 0;
  for (const word of splitKeywordInput(text)) {
    const key = keywordKey(word);
    if (have.has(key)) continue;
    have.add(key);
    D.keywords.push({ text: word, color: nextColor(D.keywords.map((k) => k.color)) });
    added++;
  }
  if (added) {
    renderKeywords();
    renderPreview();
  }
}

function renderKeywords() {
  $("#d-kw-count").textContent = D.keywords.length ? `(${D.keywords.length})` : "";
  $("#d-kw-list").replaceChildren(
    ...D.keywords.map((k, i) => {
      const chip = el(
        "li",
        { class: "kw-item", style: `--kw: ${k.color}` },
        el("input", {
          type: "color",
          value: k.color,
          title: "Highlight color",
          "aria-label": `Color for ${k.text}`,
          oninput: (e) => {
            k.color = e.target.value;
            chip.style.setProperty("--kw", k.color);
            renderPreview();
          },
        }),
        el("input", {
          type: "text",
          value: k.text,
          maxlength: "200",
          "aria-label": "Keyword",
          oninput: (e) => {
            k.text = e.target.value;
            renderPreview();
          },
          onchange: (e) => {
            if (!e.target.value.trim()) removeKeyword(i);
          },
        }),
        el("button", { type: "button", title: "Remove keyword", text: "✕", onclick: () => removeKeyword(i) }),
      );
      return chip;
    }),
  );
  renderKeywordHint();
}

function removeKeyword(i) {
  D.keywords.splice(i, 1);
  renderKeywords();
  renderPreview();
}

function renderKeywordHint() {
  const hint = $("#d-kw-hint");
  if (!D.keywords.length) hint.textContent = "Add words or phrases to highlight. Matches part of a word too (“confus” → confusion), any case.";
  else if (!D.highlightColumns.length) hint.textContent = "Tick “Highlight” on the columns to search.";
  else hint.textContent = `Searching ${D.highlightColumns.length} column${D.highlightColumns.length > 1 ? "s" : ""}.`;
}

function updateCount() {
  const shown = D.items.filter((it) => it.show).length;
  $("#d-count").textContent = `${shown} of ${D.items.length} shown`;
}

function setAllVisible(show) {
  for (const li of $("#d-fields").children) {
    if (li.hidden) continue;
    D.items[Number(li.dataset.index)].show = show;
  }
  renderFields();
  renderPreview();
}

// ---------------------------------------------------------------- preview

function renderPreview() {
  const p = D.preview;
  if (!p) return;
  const warnings = $("#d-warnings");
  warnings.replaceChildren(...p.warnings.map((w) => el("li", { text: w })));
  warnings.hidden = p.warnings.length === 0;

  const total = p.rows.length;
  D.previewPos = Math.min(Math.max(D.previewPos, 1), Math.max(total, 1));
  $("#d-prev").disabled = D.previewPos <= 1;
  $("#d-next").disabled = D.previewPos >= total;
  const box = $("#d-preview");
  if (!total) {
    $("#d-pos").textContent = "No data rows";
    box.replaceChildren(el("p", { class: "no-rows", text: "No data rows below this header row." }));
    return;
  }
  $("#d-pos").textContent = `Row ${D.previewPos} of ${total} · Excel row ${p.row_numbers[D.previewPos - 1]}`;
  const fields = D.items
    .filter((it) => it.show)
    .map((it) => ({
      header: it.header,
      label: it.label.trim() || it.header,
      letter: it.letter,
      index: it.index,
      span: it.span,
      height: it.height,
    }));
  if (!fields.length) {
    box.replaceChildren(el("p", { class: "no-rows", text: "Tick at least one field to show." }));
    return;
  }
  const matcher = buildMatcher(D.keywords);
  const hl = matcher && D.highlightColumns.length ? { columns: new Set(D.highlightColumns), matcher } : null;
  renderRecord(box, fields, p.rows[D.previewPos - 1], hl);
}

// ---------------------------------------------------------------- save / delete

function showConfirm(text, yesLabel, onYes) {
  $("#d-confirm-text").textContent = text;
  const yes = $("#d-confirm-yes");
  yes.textContent = yesLabel;
  yes.onclick = async () => {
    hideConfirm();
    await onYes();
  };
  $("#d-confirm").hidden = false;
  yes.focus();
}

function hideConfirm() {
  $("#d-confirm").hidden = true;
  $("#d-confirm-yes").onclick = null;
}

async function save() {
  const name = $("#d-name").value.trim();
  if (!name) {
    toast("Please give the layout a name.");
    $("#d-name").focus();
    return;
  }
  if (!D.items.some((it) => it.show)) {
    toast("Tick at least one field to show.");
    return;
  }
  const layout = buildLayout(name);
  const sameAsOriginal = D.original && D.original.name === name;
  try {
    await api.saveLayout(name, layout, !!sameAsOriginal);
    finish({ saved: name });
  } catch (err) {
    if (err.status !== 409) return toast(err.message);
    showConfirm(`A layout named “${name}” already exists. Replace it?`, "Replace", async () => {
      try {
        await api.saveLayout(name, layout, true);
        finish({ saved: name });
      } catch (e) {
        toast(e.message);
      }
    });
  }
}

function askDelete() {
  const name = D.original?.name;
  if (!name) return;
  showConfirm(`Delete layout “${name}”? This cannot be undone.`, "Delete", async () => {
    try {
      await api.deleteLayout(name);
      finish({ deleted: name });
    } catch (e) {
      toast(e.message);
    }
  });
}

// ---------------------------------------------------------------- wiring

function wire() {
  wired = true;
  $("#d-raw").addEventListener("click", (e) => {
    const tr = e.target.closest("tbody tr");
    if (tr && D) setHeaderRow(Number(tr.dataset.row));
  });
  $("#d-header-row").addEventListener("change", (e) => D && setHeaderRow(Number.parseInt(e.target.value, 10)));
  $("#d-data-start").addEventListener("change", (e) => {
    if (!D) return;
    const n = Number.parseInt(e.target.value, 10);
    D.dataStart = Number.isInteger(n) && n > D.headerRow ? n : null;
    syncRowInputs();
    updateRawClasses();
    refreshPreviewSoon();
  });
  $("#d-stop-blank").addEventListener("change", (e) => {
    if (!D) return;
    D.stopBlank = e.target.checked;
    refreshPreviewSoon();
  });
  $("#d-field-search").addEventListener("input", () => D && renderFields());
  $("#d-all").addEventListener("click", () => D && setAllVisible(true));
  $("#d-none").addEventListener("click", () => D && setAllVisible(false));
  $("#d-prev").addEventListener("click", () => {
    if (!D) return;
    D.previewPos--;
    renderPreview();
  });
  $("#d-next").addEventListener("click", () => {
    if (!D) return;
    D.previewPos++;
    renderPreview();
  });
  $("#d-save").addEventListener("click", () => D && save());
  $("#d-delete").addEventListener("click", () => D && askDelete());
  $("#d-cancel").addEventListener("click", () => D && finish(null));
  $("#d-confirm-no").addEventListener("click", hideConfirm);
  const kwInput = $("#d-kw-input");
  const addFromInput = () => {
    if (!D) return;
    addKeywords(kwInput.value);
    kwInput.value = "";
  };
  kwInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      addFromInput();
    }
  });
  // A one-line input drops line breaks, so split pasted lists here.
  kwInput.addEventListener("paste", (e) => {
    const text = e.clipboardData?.getData("text") ?? "";
    if (!D || !/[,\n\r]/.test(text)) return;
    e.preventDefault();
    addKeywords(text);
  });
  $("#d-kw-add").addEventListener("click", addFromInput);
  $("#d-name").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && D) save();
  });
}
