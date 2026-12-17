import assert from "node:assert/strict";
import { test } from "node:test";
import { parseViewBox } from "./svg-to-png.ts";

test("parseViewBox reads an integer viewBox", () => {
  const svg = '<svg viewBox="0 0 600 620" width="100%">';
  assert.deepEqual(parseViewBox(svg), { width: 600, height: 620 });
});

test("parseViewBox reads a fractional viewBox height", () => {
  // Card heights accumulate fractional line-height maths; the old integer-only
  // regex returned no match here and fell back to 620.
  const svg = '<svg viewBox="0 0 600 703.4" width="100%">';
  assert.deepEqual(parseViewBox(svg), { width: 600, height: 703 });
});

test("parseViewBox falls back to the default card size without a viewBox", () => {
  assert.deepEqual(parseViewBox("<svg></svg>"), { width: 600, height: 620 });
});
