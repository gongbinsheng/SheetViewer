// Pure functions for filtering rows and moving between them.
// No DOM access here, so they can be tested with `node --test`.
//
// A filter is { column: "<header>", value: string | null }. null means "(All)";
// "" matches blank cells.

export const BLANK_LABEL = "(blank)";

/** Map of header name -> column index. */
export function indexHeaders(headers) {
  const map = new Map();
  headers.forEach((h, i) => map.set(h, i));
  return map;
}

function activeFilters(filters, headerIndex, skip = -1) {
  const out = [];
  filters.forEach((f, i) => {
    if (i === skip || f.value === null || f.value === undefined) return;
    const col = headerIndex.get(f.column);
    if (col === undefined) return;
    out.push({ col, value: f.value });
  });
  return out;
}

function rowMatches(row, active) {
  for (const { col, value } of active) {
    if ((row[col] ?? "").trim() !== value.trim()) return false;
  }
  return true;
}

/** Indices of rows that match every filter (AND). */
export function filterRows(rows, filters, headerIndex) {
  const active = activeFilters(filters, headerIndex);
  const out = [];
  for (let i = 0; i < rows.length; i++) if (rowMatches(rows[i], active)) out.push(i);
  return out;
}

/**
 * Values for filters[filterIdx]'s column, among rows that match the *other*
 * filters, in order of first appearance, with counts. The filter's own chosen
 * value is always included (count 0 if nothing matches) so it never vanishes.
 */
export function valueOptions(rows, filters, headerIndex, filterIdx) {
  const f = filters[filterIdx];
  const col = headerIndex.get(f.column);
  if (col === undefined) return [];
  const active = activeFilters(filters, headerIndex, filterIdx);
  const counts = new Map();
  for (const row of rows) {
    if (!rowMatches(row, active)) continue;
    const v = (row[col] ?? "").trim();
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  const out = [...counts].map(([value, count]) => ({ value, count }));
  if (f.value !== null && f.value !== undefined && !counts.has(f.value.trim())) {
    out.unshift({ value: f.value, count: 0 });
  }
  return out;
}

/** Display text for a filter value. */
export function valueLabel(value) {
  return value === "" ? BLANK_LABEL : value;
}

/** Clamp a 1-based position into 1..total (0 when there are no rows). */
export function clampPosition(pos, total) {
  if (total <= 0) return 0;
  const n = Math.trunc(Number(pos));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(n, total);
}

/**
 * After the matching set changes: stay on the same row if it still matches,
 * otherwise go to position 1.
 */
export function keepPosition(prevRowIndex, matching) {
  if (matching.length === 0) return 0;
  const at = prevRowIndex === null || prevRowIndex === undefined ? -1 : matching.indexOf(prevRowIndex);
  return at >= 0 ? at + 1 : 1;
}

/**
 * Serialize view state into a URL hash (without the leading '#').
 * `highlights` is {keywords, columns}, or null when they are the layout's own.
 */
export function encodeState({ file, sheet, layout, filters, highlights, pos }) {
  const p = new URLSearchParams();
  if (file) p.set("file", file);
  if (sheet) p.set("sheet", sheet);
  if (layout) p.set("layout", layout);
  if (filters && filters.length) p.set("f", JSON.stringify(filters.map((f) => [f.column, f.value])));
  if (highlights) {
    p.set("hl", JSON.stringify([highlights.keywords.map((k) => [k.text, k.color]), highlights.columns]));
  }
  if (pos) p.set("pos", String(pos));
  return p.toString();
}

function decodeHighlights(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!Array.isArray(raw) || !Array.isArray(raw[0]) || !Array.isArray(raw[1])) return null;
  return {
    keywords: raw[0]
      .filter((k) => Array.isArray(k) && typeof k[0] === "string" && /^#[0-9a-f]{6}$/i.test(k[1]))
      .map(([text, color]) => ({ text, color: color.toLowerCase() })),
    columns: raw[1].filter((c) => typeof c === "string"),
  };
}

/** Parse a URL hash produced by encodeState. Bad input yields empty fields. */
export function decodeState(hash) {
  const p = new URLSearchParams(String(hash || "").replace(/^#/, ""));
  let filters = null;
  if (p.has("f")) {
    try {
      const raw = JSON.parse(p.get("f"));
      if (Array.isArray(raw)) {
        filters = raw
          .filter((x) => Array.isArray(x) && typeof x[0] === "string")
          .map(([column, value]) => ({ column, value: typeof value === "string" ? value : null }));
      }
    } catch {
      filters = null;
    }
  }
  const pos = Number.parseInt(p.get("pos") ?? "", 10);
  return {
    file: p.get("file"),
    sheet: p.get("sheet"),
    layout: p.get("layout"),
    filters,
    highlights: p.has("hl") ? decodeHighlights(p.get("hl")) : null,
    pos: Number.isFinite(pos) ? pos : null,
  };
}
