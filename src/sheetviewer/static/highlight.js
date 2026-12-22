// Keyword highlighting: pure functions, no DOM, so they can be tested with `node --test`.
//
// A keyword is { text, color }. Matching is case-insensitive and partial: a
// keyword matches anywhere inside a word, and the whole word is highlighted,
// so "confus" marks "Confusion" and "confusing". A hyphen between letters joins
// a word, so "alike" marks all of "look-alike". Spaces inside a keyword match
// any run of whitespace, so "late fee" also matches "Late  Fee" or a line break.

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

/** Keywords ready to save: trimmed copies, without blanks or repeats (the first one wins). */
export function cleanKeywords(keywords) {
  const seen = new Set();
  const out = [];
  for (const { text, color } of keywords ?? []) {
    const key = keywordKey(text);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ text: text.trim(), color });
  }
  return out;
}

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const WORD_CHAR = /[\p{L}\p{N}_]/u;
const HYPHEN = /[-\u2010\u2011]/u; // hyphen-minus, hyphen, non-breaking hyphen

/**
 * Compile keywords into a matcher, or null when there is nothing to match.
 * Each keyword is a capture group, longest first, so "late fee" wins over "late".
 */
export function buildMatcher(keywords) {
  const byKey = new Map();
  for (const kw of keywords ?? []) {
    const key = keywordKey(kw.text ?? "");
    if (key && !byKey.has(key)) byKey.set(key, kw.color);
  }
  if (byKey.size === 0) return null;
  const keys = [...byKey.keys()].sort((a, b) => b.length - a.length);
  const groups = keys.map((key) => `(${key.split(" ").map(escapeRegExp).join("\\s+")})`);
  const regex = new RegExp(groups.join("|"), "giu");
  return { regex, colors: keys.map((key) => byKey.get(key)) };
}

/**
 * Cut `text` into [{text, color}] pieces; color is null for unmatched text.
 * A keyword found inside a word highlights the whole word, hyphenated parts included.
 */
export function splitHighlights(text, matcher) {
  const value = String(text ?? "");
  if (!matcher || !value) return [{ text: value, color: null }];
  const isLetter = (i) => i >= 0 && i < value.length && WORD_CHAR.test(value[i]);
  // Part of the word: a letter, or a hyphen with letters on both sides.
  const isWord = (i) => isLetter(i) || (HYPHEN.test(value[i] ?? "") && isLetter(i - 1) && isLetter(i + 1));
  const regex = new RegExp(matcher.regex.source, matcher.regex.flags); // own lastIndex
  const out = [];
  let last = 0;
  let m;
  while ((m = regex.exec(value)) !== null) {
    if (!m[0]) {
      regex.lastIndex++; // defensive: never loop on an empty match
      continue;
    }
    let start = m.index;
    let end = start + m[0].length;
    while (start > last && isWord(start - 1)) start--;
    while (isWord(end)) end++;
    if (start > last) out.push({ text: value.slice(last, start), color: null });
    const group = m.findIndex((g, i) => i > 0 && g !== undefined);
    out.push({ text: value.slice(start, end), color: matcher.colors[group - 1] ?? null });
    last = regex.lastIndex = end;
  }
  if (last < value.length) out.push({ text: value.slice(last), color: null });
  return out.length ? out : [{ text: value, color: null }];
}
