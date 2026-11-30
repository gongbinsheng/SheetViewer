// Draws one data row as a page of label/value fields. Shared by viewer and designer preview.

import { el } from "./dom.js";

function valueNode(text) {
  if (!text || !text.trim()) return el("div", { class: "value empty", text: "—" });
  return el("div", { class: "value", text });
}

/**
 * @param {HTMLElement} container
 * @param {{header:string,label:string,letter:string,index:number,span:string}[]} fields
 * @param {string[]} row
 */
export function renderRecord(container, fields, row) {
  container.replaceChildren(
    ...fields.map((f) =>
      el(
        "section",
        { class: `field ${f.span === "full" ? "full" : "half"}` },
        el(
          "div",
          { class: "label" },
          el("span", { text: f.label }),
          el("span", { class: "letter", text: f.letter, title: f.label === f.header ? `Column ${f.letter}` : `Column ${f.letter} · ${f.header}` }),
        ),
        valueNode(row[f.index] ?? ""),
      ),
    ),
  );
}

/** Columns not on the page, as a compact list. */
export function renderOthers(container, headers, letters, shownIndices, row) {
  const shown = new Set(shownIndices);
  const items = [];
  headers.forEach((h, i) => {
    if (shown.has(i)) return;
    const v = row[i] ?? "";
    items.push(
      el(
        "div",
        { class: `other ${v.trim() ? "" : "is-empty"}` },
        el("div", { class: "other-label" }, el("span", { class: "letter", text: letters[i] }), " ", h),
        el("div", { class: "other-value", text: v.trim() ? v : "—" }),
      ),
    );
  });
  container.replaceChildren(...items);
  return items.length;
}
