import assert from "node:assert/strict";
import { test } from "node:test";

import { mergeIntoLayout, resetFilters, sameSettings } from "./settings.js";

const kw = (text, color = "#ffe066") => ({ text, color });
const settings = (over = {}) => ({
  filterColumns: ["Customer", "Status"],
  highlightColumns: ["Notes", "Status"],
  keywords: [kw("late"), kw("refund", "#a5d8ff")],
  ...over,
});

test("equal settings are the same, whatever the order of highlight columns", () => {
  assert.ok(sameSettings(settings(), settings()));
  assert.ok(sameSettings(settings(), settings({ highlightColumns: ["Status", "Notes"] })));
});

test("a second filter on the same column is not a change to the layout", () => {
  assert.ok(sameSettings(settings(), settings({ filterColumns: ["Customer", "Status", "Customer"] })));
});

test("filter order, columns, keyword text and color all count as changes", () => {
  assert.ok(!sameSettings(settings(), settings({ filterColumns: ["Status", "Customer"] })));
  assert.ok(!sameSettings(settings(), settings({ filterColumns: ["Customer"] })));
  assert.ok(!sameSettings(settings(), settings({ highlightColumns: ["Notes"] })));
  assert.ok(!sameSettings(settings(), settings({ keywords: [kw("late")] })));
  assert.ok(!sameSettings(settings(), settings({ keywords: [kw("late", "#b2f2bb"), kw("refund", "#a5d8ff")] })));
});

test("a keyword left blank while editing is ignored", () => {
  assert.ok(sameSettings(settings(), settings({ keywords: [...settings().keywords, kw("  ")] })));
});

test("mergeIntoLayout replaces the three lists and nothing else", () => {
  const layout = {
    name: "Weekly",
    header_row: 4,
    fields: [{ source: "Notes" }],
    filter_columns: ["Date"],
    highlight_columns: [],
    keywords: [kw("old")],
  };
  const before = structuredClone(layout);
  const merged = mergeIntoLayout(layout, settings({ filterColumns: ["Status", "Status"] }), [
    "Customer",
    "Status",
    "Notes",
    "Date",
  ]);
  assert.deepEqual(merged, {
    name: "Weekly",
    header_row: 4,
    fields: [{ source: "Notes" }],
    filter_columns: ["Status"],
    highlight_columns: ["Notes", "Status"],
    keywords: [kw("late"), kw("refund", "#a5d8ff")],
  });
  assert.deepEqual(layout, before);
});

test("mergeIntoLayout keeps saved columns that this sheet does not have", () => {
  const layout = { filter_columns: ["Region", "Customer"], highlight_columns: ["Comments"], keywords: [] };
  const merged = mergeIntoLayout(layout, settings({ filterColumns: ["Status"], highlightColumns: ["Notes"] }), [
    "Customer",
    "Status",
    "Notes",
  ]);
  assert.deepEqual(merged.filter_columns, ["Status", "Region"]);
  assert.deepEqual(merged.highlight_columns, ["Notes", "Comments"]);
});

test("resetFilters restores the saved columns and keeps their chosen values", () => {
  const filters = [
    { column: "Notes", value: "x" },
    { column: "Status", value: "" },
  ];
  assert.deepEqual(resetFilters(filters, ["Customer", "Status"]), [
    { column: "Customer", value: null },
    { column: "Status", value: "" },
  ]);
});
