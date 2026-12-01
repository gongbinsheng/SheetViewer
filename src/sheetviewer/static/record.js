// Draws one data row as a page of label/value fields. Shared by viewer and designer preview.

import { el } from "./dom.js";
import { splitHighlights } from "./highlight.js";

/** Field widths, narrowest first, with the labels the designer shows. */
export const SPAN_CHOICES = [
  ["quarter", "1/4"],
  ["third", "1/3"],
  ["half", "1/2"],
  ["two-thirds", "2/3"],
  ["three-quarters", "3/4"],
  ["full", "Full"],
];
const SPANS = SPAN_CHOICES.map(([v]) => v);

/** Field heights for the designer: "auto", a fixed number of lines, or "unlimited". */
export const HEIGHT_CHOICES = [
  ["auto", "Auto"],
  ["1", "1 line"],
  ["3", "3 lines"],
  ["5", "5 lines"],
  ["10", "10 lines"],
  ["20", "20 lines"],
  ["unlimited", "Unlimited"],
];
export const MAX_LINES = 50;

/** Turn a stored or selected height into "auto" | "unlimited" | whole number of lines. */
export function normalizeHeight(height) {
  if (height === "unlimited") return "unlimited";
  const n = typeof height === "number" ? height : /^\d+$/.test(String(height)) ? Number(height) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= MAX_LINES ? n : "auto";
}

/** CSS class and inline style for a value box of the given height. */
export function heightBox(height) {
  const h = normalizeHeight(height);
  if (h === "auto") return { cls: "h-auto", style: null };
  if (h === "unlimited") return { cls: "h-unlimited", style: null };
  if (h === 1) return { cls: "h-one", style: null };
  return { cls: "h-lines", style: `--lines: ${h}` };
}

/**
 * Text with keyword matches wrapped in <mark>, as DOM nodes (never HTML).
 * `matcher` comes from buildMatcher(); null means no highlighting.
 */
export function highlightedNodes(text, matcher) {
  return splitHighlights(text, matcher).map((part) =>
    part.color ? el("mark", { class: "kw", style: `--kw: ${part.color}`, text: part.text }) : part.text,
  );
}

/** The matcher to use for a column, or null. `hl` is {columns: Set<header>, matcher} or null. */
function matcherFor(hl, header) {
  return hl?.matcher && hl.columns?.has(header) ? hl.matcher : null;
}

function valueNode(text, height, matcher = null) {
  const { cls, style } = heightBox(height);
  const empty = !text || !text.trim();
  return el(
    "div",
    {
      class: `value ${cls}${empty ? " empty" : ""}`,
      style,
      text: empty ? "—" : matcher ? null : text,
      // A one-line box cuts text off; show the full text on hover.
      title: cls === "h-one" && !empty ? text.slice(0, 2000) : null,
    },
    !empty && matcher ? highlightedNodes(text, matcher) : null,
  );
}

/**
 * @param {HTMLElement} container
 * @param {{header:string,label:string,letter:string,index:number,span:string,height:string|number}[]} fields
 * @param {string[]} row
 * @param {{columns: Set<string>, matcher: object|null}|null} hl  keyword highlighting
 */
export function renderRecord(container, fields, row, hl = null) {
  container.replaceChildren(
    ...fields.map((f) =>
      el(
        "section",
        { class: `field span-${SPANS.includes(f.span) ? f.span : "half"}` },
        el(
          "div",
          { class: "label" },
          el("span", { text: f.label }),
          el("span", { class: "letter", text: f.letter, title: f.label === f.header ? `Column ${f.letter}` : `Column ${f.letter} · ${f.header}` }),
        ),
        valueNode(row[f.index] ?? "", f.height, matcherFor(hl, f.header)),
      ),
    ),
  );
}

/** Columns not on the page, as a compact list. */
export function renderOthers(container, headers, letters, shownIndices, row, hl = null) {
  const shown = new Set(shownIndices);
  const items = [];
  headers.forEach((h, i) => {
    if (shown.has(i)) return;
    const v = row[i] ?? "";
    const matcher = v.trim() ? matcherFor(hl, h) : null;
    items.push(
      el(
        "div",
        { class: `other ${v.trim() ? "" : "is-empty"}` },
        el("div", { class: "other-label" }, el("span", { class: "letter", text: letters[i] }), " ", h),
        el(
          "div",
          { class: "other-value", text: matcher ? null : v.trim() ? v : "—" },
          matcher ? highlightedNodes(v, matcher) : null,
        ),
      ),
    );
  });
  container.replaceChildren(...items);
  return items.length;
}
