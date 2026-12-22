import { test } from "node:test";
import assert from "node:assert/strict";

import { PALETTE, buildMatcher, cleanKeywords, nextColor, splitHighlights, splitKeywordInput } from "./highlight.js";

const kw = (text, color = "#ffe066") => ({ text, color });
const marked = (text, keywords) =>
  splitHighlights(text, buildMatcher(keywords))
    .filter((p) => p.color)
    .map((p) => p.text);

test("partial matches highlight the whole word", () => {
  assert.deepEqual(marked("Confusion, confusing; confused. unconfused", [kw("confus")]), [
    "Confusion",
    "confusing",
    "confused",
    "unconfused",
  ]);
  assert.deepEqual(marked("Pay now. payment repay Pay.", [kw("pay")]), ["Pay", "payment", "repay", "Pay"]);
});

test("hyphenated words are highlighted whole", () => {
  assert.deepEqual(marked("a look-alike and a sound\u2011alike", [kw("alike")]), ["look-alike", "sound\u2011alike"]);
  assert.deepEqual(marked("follow-up-email", [kw("up")]), ["follow-up-email"]);
  // a hyphen without letters on both sides is not part of the word
  assert.deepEqual(marked("alike - else, -alike-", [kw("alike")]), ["alike", "alike"]);
});

test("unrelated words stay plain", () => {
  const parts = splitHighlights("a confusing case", buildMatcher([kw("confus")]));
  assert.deepEqual(parts, [
    { text: "a ", color: null },
    { text: "confusing", color: "#ffe066" },
    { text: " case", color: null },
  ]);
});

test("any case", () => {
  assert.deepEqual(marked("URGENT and urgent and Urgent", [kw("Urgent")]), ["URGENT", "urgent", "Urgent"]);
});

test("phrases match across extra spaces and line breaks", () => {
  assert.deepEqual(marked("a Late  Fee and late\nfees", [kw("late fee")]), ["Late  Fee", "late\nfees"]);
});

test("longest keyword wins", () => {
  const parts = splitHighlights("late fee, lately", buildMatcher([kw("late", "#a5d8ff"), kw("late fee", "#b2f2bb")]));
  assert.deepEqual(parts, [
    { text: "late fee", color: "#b2f2bb" },
    { text: ", ", color: null },
    { text: "lately", color: "#a5d8ff" },
  ]);
});

test("the first keyword in a word sets its color", () => {
  const parts = splitHighlights("payconfusion", buildMatcher([kw("confus", "#a5d8ff"), kw("pay", "#b2f2bb")]));
  assert.deepEqual(parts, [{ text: "payconfusion", color: "#b2f2bb" }]);
});

test("regex characters are literal", () => {
  assert.deepEqual(marked("C++ and C# and aXb and a.b", [kw("C++"), kw("a.b")]), ["C++", "a.b"]);
  assert.deepEqual(marked("cost (USD) here", [kw("(usd)")]), ["(USD)"]);
});

test("whole words are found for non-ASCII letters", () => {
  assert.deepEqual(marked("café cafés Café l'été", [kw("café"), kw("ét")]), ["café", "cafés", "Café", "été"]);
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

test("cleanKeywords trims, drops blanks and repeats, and copies", () => {
  const input = [kw(" late  fee "), kw("  "), kw("LATE fee", "#a5d8ff"), kw("pay")];
  const out = cleanKeywords(input);
  assert.deepEqual(
    out.map((k) => k.text),
    ["late  fee", "pay"],
  );
  assert.notEqual(out[1], input[3]);
  assert.deepEqual(cleanKeywords(undefined), []);
});
