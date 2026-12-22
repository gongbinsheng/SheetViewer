import { test } from "node:test";
import assert from "node:assert/strict";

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

const headers = ["Order", "Customer", "Status"];
const rows = [
  ["1", "Acme", "Shipped"],
  ["2", "Globex", "Pending"],
  ["3", "Acme", "Pending"],
  ["4", "Acme", "Shipped"],
  ["5", "Initech", ""],
  ["6", "Acme ", "Shipped"],
];
const idx = indexHeaders(headers);

test("no active filters matches everything", () => {
  assert.deepEqual(filterRows(rows, [{ column: "Customer", value: null }], idx), [0, 1, 2, 3, 4, 5]);
});

test("filters combine with AND and ignore surrounding spaces", () => {
  const filters = [
    { column: "Customer", value: "Acme" },
    { column: "Status", value: "Shipped" },
  ];
  assert.deepEqual(filterRows(rows, filters, idx), [0, 3, 5]);
});

test("blank value matches blank cells", () => {
  assert.deepEqual(filterRows(rows, [{ column: "Status", value: "" }], idx), [4]);
  assert.equal(valueLabel(""), "(blank)");
});

test("unknown filter column is ignored", () => {
  assert.equal(filterRows(rows, [{ column: "Region", value: "x" }], idx).length, rows.length);
  assert.deepEqual(valueOptions(rows, [{ column: "Region", value: null }], idx, 0), []);
});

test("value options are narrowed by the other filters, with counts", () => {
  const filters = [
    { column: "Customer", value: "Acme" },
    { column: "Status", value: null },
  ];
  assert.deepEqual(valueOptions(rows, filters, idx, 1), [
    { value: "Shipped", count: 3 },
    { value: "Pending", count: 1 },
  ]);
  // A filter's own value does not narrow its own options.
  assert.deepEqual(valueOptions(rows, filters, idx, 0), [
    { value: "Acme", count: 4 },
    { value: "Globex", count: 1 },
    { value: "Initech", count: 1 },
  ]);
});

test("a chosen value with no matches stays listed with count 0", () => {
  const filters = [
    { column: "Customer", value: "Globex" },
    { column: "Status", value: "Shipped" },
  ];
  assert.deepEqual(valueOptions(rows, filters, idx, 1), [
    { value: "Shipped", count: 0 },
    { value: "Pending", count: 1 },
  ]);
  assert.deepEqual(filterRows(rows, filters, idx), []);
});

test("clampPosition", () => {
  assert.equal(clampPosition(5, 3), 3);
  assert.equal(clampPosition(0, 3), 1);
  assert.equal(clampPosition(-2, 3), 1);
  assert.equal(clampPosition("2", 3), 2);
  assert.equal(clampPosition("abc", 3), 1);
  assert.equal(clampPosition(2.7, 3), 2);
  assert.equal(clampPosition(1, 0), 0);
});

test("keepPosition stays on the same row if it still matches", () => {
  assert.equal(keepPosition(3, [0, 3, 5]), 2);
  assert.equal(keepPosition(2, [0, 3, 5]), 1);
  assert.equal(keepPosition(null, [0, 3]), 1);
  assert.equal(keepPosition(2, []), 0);
});

test("state round-trips through the URL hash", () => {
  const state = {
    file: "abc",
    sheet: "Data & more",
    layout: "Weekly: Sales",
    filters: [
      { column: "Cust:omer", value: "Acme & Co" },
      { column: "Status", value: null },
      { column: "Notes", value: "" },
    ],
    highlights: null,
    pos: 7,
  };
  assert.deepEqual(decodeState("#" + encodeState(state)), state);
});

test("unsaved highlights round-trip through the URL hash, even when empty", () => {
  for (const highlights of [
    { keywords: [{ text: "late & fee", color: "#ffe066" }], columns: ["Notes", "A,B"] },
    { keywords: [], columns: [] },
  ]) {
    assert.deepEqual(decodeState("#" + encodeState({ file: "abc", highlights })).highlights, highlights);
  }
});

test("decodeState drops malformed highlights", () => {
  const hash = (value) => "#" + new URLSearchParams({ hl: JSON.stringify(value) });
  assert.deepEqual(
    decodeState(hash([[["ok", "#FFE066"], ["bad", "red;x:y"], [1, "#ffe066"], "junk"], ["Notes", 5]])).highlights,
    { keywords: [{ text: "ok", color: "#ffe066" }], columns: ["Notes"] },
  );
  assert.equal(decodeState(hash({ a: 1 })).highlights, null);
  assert.equal(decodeState("#hl=%7Bbad").highlights, null);
});

test("decodeState tolerates junk", () => {
  assert.deepEqual(decodeState("#f=%7Bbad&pos=x"), {
    file: null,
    sheet: null,
    layout: null,
    filters: null,
    highlights: null,
    pos: null,
  });
});
