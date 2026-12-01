import { test } from "node:test";
import assert from "node:assert/strict";

import { PALETTE, buildMatcher, nextColor, splitHighlights, splitKeywordInput } from "./highlight.js";

const kw = (text, color = "#ffe066") => ({ text, color });
const marked = (text, keywords) =>
  splitHighlights(text, buildMatcher(keywords))
    .filter((p) => p.color)
    .map((p) => p.text);

test("whole words only", () => {
  assert.deepEqual(marked("Pay now. payment repay Pay.", [kw("pay")]), ["Pay", "Pay"]);
});

test("any case", () => {
  assert.deepEqual(marked("URGENT and urgent and Urgent", [kw("Urgent")]), ["URGENT", "urgent", "Urgent"]);
});

test("phrases match across extra spaces and line breaks", () => {
  assert.deepEqual(marked("a Late  Fee and late\nfee", [kw("late fee")]), ["Late  Fee", "late\nfee"]);
});

test("longest keyword wins", () => {
  const parts = splitHighlights("late fee, late", buildMatcher([kw("late", "#a5d8ff"), kw("late fee", "#b2f2bb")]));
  assert.deepEqual(parts, [
    { text: "late fee", color: "#b2f2bb" },
    { text: ", ", color: null },
    { text: "late", color: "#a5d8ff" },
  ]);
});

test("regex characters are literal", () => {
  assert.deepEqual(marked("C++ and C# and aXb and a.b", [kw("C++"), kw("a.b")]), ["C++", "a.b"]);
});

test("word edges work for non-ASCII letters", () => {
  assert.deepEqual(marked("café cafés Café", [kw("café")]), ["café", "Café"]);
});

test("each keyword keeps its color", () => {
  const parts = splitHighlights("red blue", buildMatcher([kw("red", "#ffc9c9"), kw("blue", "#a5d8ff")]));
  assert.deepEqual(
    parts.filter((p) => p.color).map((p) => p.color),
    ["#ffc9c9", "#a5d8ff"],
  );
});

test("no keywords, no matches, empty text", () => {
  assert.equal(buildMatcher([]), null);
  assert.equal(buildMatcher([kw("  ")]), null);
  assert.deepEqual(splitHighlights("hello", null), [{ text: "hello", color: null }]);
  assert.deepEqual(splitHighlights("hello", buildMatcher([kw("bye")])), [{ text: "hello", color: null }]);
  assert.deepEqual(splitHighlights("", buildMatcher([kw("bye")])), [{ text: "", color: null }]);
});

test("pieces join back to the original text", () => {
  const text = "Pay the late fee (pay!) now";
  const parts = splitHighlights(text, buildMatcher([kw("pay"), kw("late fee")]));
  assert.equal(parts.map((p) => p.text).join(""), text);
});

test("nextColor picks unused palette colors, then cycles", () => {
  assert.equal(nextColor([]), PALETTE[0]);
  assert.equal(nextColor([PALETTE[0].toUpperCase()]), PALETTE[1]);
  assert.equal(nextColor(PALETTE), PALETTE[0]);
  assert.equal(nextColor([...PALETTE, PALETTE[0]]), PALETTE[1]);
});

test("splitKeywordInput splits on commas and new lines", () => {
  assert.deepEqual(splitKeywordInput(" pay, late fee\nurgent,,\r\n "), ["pay", "late fee", "urgent"]);
});
