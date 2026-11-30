import { test } from "node:test";
import assert from "node:assert/strict";

import { HEIGHT_CHOICES, heightBox, normalizeHeight } from "./record.js";

test("normalizeHeight accepts auto, unlimited and 1..50 lines", () => {
  assert.equal(normalizeHeight("auto"), "auto");
  assert.equal(normalizeHeight(undefined), "auto");
  assert.equal(normalizeHeight("unlimited"), "unlimited");
  assert.equal(normalizeHeight(5), 5);
  assert.equal(normalizeHeight("10"), 10);
  assert.equal(normalizeHeight(0), "auto");
  assert.equal(normalizeHeight(51), "auto");
  assert.equal(normalizeHeight("2.5"), "auto");
  assert.equal(normalizeHeight("tall"), "auto");
});

test("every designer choice normalizes to itself", () => {
  for (const [value] of HEIGHT_CHOICES) {
    assert.equal(String(normalizeHeight(value)), value);
  }
});

test("heightBox picks the CSS class", () => {
  assert.deepEqual(heightBox("auto"), { cls: "h-auto", style: null });
  assert.deepEqual(heightBox("unlimited"), { cls: "h-unlimited", style: null });
  assert.deepEqual(heightBox(1), { cls: "h-one", style: null });
  assert.deepEqual(heightBox(5), { cls: "h-lines", style: "--lines: 5" });
});
