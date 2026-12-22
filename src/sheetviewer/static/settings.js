// The part of a layout that the viewer's settings panel can change: which
// columns have filters, and the keyword highlights. Pure functions, no DOM, so
// they can be tested with `node --test`.
//
// Settings are { filterColumns: string[], highlightColumns: string[], keywords: {text, color}[] }.

import { cleanKeywords } from "./highlight.js";

const unique = (list) => [...new Set(list)];

/** One comparable form for settings that would be saved the same way. */
function canonical({ filterColumns, highlightColumns, keywords }) {
  return JSON.stringify([
    unique(filterColumns),
    unique(highlightColumns).sort(),
    cleanKeywords(keywords).map((k) => [k.text, k.color.toLowerCase()]),
  ]);
}

/** True when saving `a` or `b` would give the same layout. */
export function sameSettings(a, b) {
  return canonical(a) === canonical(b);
}

/**
 * A copy of `layout` with these settings. Saved columns that are not among this
 * sheet's `headers` are kept, so saving here does not break a similar sheet.
 */
export function mergeIntoLayout(layout, settings, headers) {
  const here = new Set(headers);
  const merge = (chosen, saved) => unique([...chosen, ...(saved ?? []).filter((c) => !here.has(c))]);
  return {
    ...layout,
    filter_columns: merge(settings.filterColumns, layout.filter_columns),
    highlight_columns: merge(settings.highlightColumns, layout.highlight_columns),
    keywords: cleanKeywords(settings.keywords),
  };
}

/** Filters for the saved columns, keeping the values already chosen for them. */
export function resetFilters(filters, savedColumns) {
  return savedColumns.map((column) => ({
    column,
    value: filters.find((f) => f.column === column)?.value ?? null,
  }));
}
