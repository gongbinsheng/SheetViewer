// Keyword highlighting: pure functions, no DOM, so they can be tested with `node --test`.
//
// A keyword is { text, color }. Matching is case-insensitive and on whole words:
// "pay" matches "Pay." but not "payment". Spaces inside a keyword match any run
// of whitespace, so "late fee" also matches "Late  Fee" or a line break.

/** Light backgrounds that stay readable with dark text, in light and dark themes. */
export const PALETTE = [
  "#ffe066", // yellow
  "#a5d8ff", // blue
  "#b2f2bb", // green
  "#ffc9c9", // red
  "#d0bfff", // violet
  "#ffd8a8", // orange
  "#99e9f2", // cyan
  "#fcc2d7", // pink
  "#c0eb75", // lime
  "#e9ecef", // grey
];

/** The first palette color not in `used`; when all are taken, keep cycling. */
export function nextColor(used) {
  const list = [...used].map((c) => String(c).toLowerCase());
  const taken = new Set(list);
  const free = PALETTE.find((c) => !taken.has(c));
  return free ?? PALETTE[list.length % PALETTE.length];
}

/** Case- and spacing-insensitive identity of a keyword or matched text. */
export function keywordKey(text) {
  return String(text).trim().split(/\s+/).join(" ").toLowerCase();
}

/** Split pasted text on commas and new lines into keywords. */
export function splitKeywordInput(text) {
  return String(text)
    .split(/[,\n\r]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Compile keywords into a matcher, or null when there is nothing to match.
 * Longer keywords come first, so "late fee" wins over "late".
 */
export function buildMatcher(keywords) {
  const colors = new Map();
  for (const kw of keywords ?? []) {
    const key = keywordKey(kw.text ?? "");
    if (key && !colors.has(key)) colors.set(key, kw.color);
  }
  if (colors.size === 0) return null;
  const alternatives = [...colors.keys()]
    .sort((a, b) => b.length - a.length)
    .map((key) => key.split(" ").map(escapeRegExp).join("\\s+"));
  const regex = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${alternatives.join("|")})(?![\\p{L}\\p{N}_])`, "giu");
  return { regex, colors };
}

/** Cut `text` into [{text, color}] pieces; color is null for unmatched text. */
export function splitHighlights(text, matcher) {
  const value = String(text ?? "");
  if (!matcher || !value) return [{ text: value, color: null }];
  const out = [];
  let last = 0;
  for (const m of value.matchAll(matcher.regex)) {
    if (m.index > last) out.push({ text: value.slice(last, m.index), color: null });
    out.push({ text: m[0], color: matcher.colors.get(keywordKey(m[0])) ?? null });
    last = m.index + m[0].length;
  }
  if (last < value.length) out.push({ text: value.slice(last), color: null });
  return out.length ? out : [{ text: value, color: null }];
}
