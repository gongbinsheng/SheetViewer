// The keyword editor: a box to add keywords, and a list of chips to recolor,
// edit or remove them. Used by the designer and the viewer's settings panel.

import { el } from "./dom.js";
import { keywordKey, nextColor, splitKeywordInput } from "./highlight.js";

/**
 * @param {object} opts
 * @param {HTMLInputElement} opts.input
 * @param {HTMLButtonElement} opts.addButton
 * @param {HTMLElement} opts.list
 * @param {HTMLElement} opts.count
 * @param {() => {text: string, color: string}[]|null} opts.getKeywords
 *   the live list, which the editor changes in place; null while there is nothing to edit
 * @param {(change: {added: boolean}) => void} opts.onChange
 * @returns {{render: () => void}} call render() after replacing the list
 */
export function createKeywordEditor({ input, addButton, list, count, getKeywords, onChange }) {
  /** Add keywords from typed or pasted text (comma or line separated); skip blanks and repeats. */
  function add(text) {
    const keywords = getKeywords();
    if (!keywords) return;
    const have = new Set(keywords.map((k) => keywordKey(k.text)));
    let added = false;
    for (const word of splitKeywordInput(text)) {
      const key = keywordKey(word);
      if (have.has(key)) continue;
      have.add(key);
      keywords.push({ text: word, color: nextColor(keywords.map((k) => k.color)) });
      added = true;
    }
    if (!added) return;
    render();
    onChange({ added: true });
  }

  function remove(keyword) {
    const keywords = getKeywords();
    const at = keywords?.indexOf(keyword) ?? -1;
    if (at < 0) return;
    keywords.splice(at, 1);
    render();
    onChange({ added: false });
  }

  function chip(k) {
    const item = el(
      "li",
      { class: "kw-item", style: `--kw: ${k.color}` },
      el("input", {
        type: "color",
        value: k.color,
        title: "Highlight color",
        "aria-label": `Color for ${k.text}`,
        oninput: (e) => {
          k.color = e.target.value;
          item.style.setProperty("--kw", k.color);
          onChange({ added: false });
        },
      }),
      el("input", {
        type: "text",
        value: k.text,
        maxlength: "200",
        "aria-label": "Keyword",
        oninput: (e) => {
          k.text = e.target.value;
          onChange({ added: false });
        },
        onchange: (e) => {
          if (!e.target.value.trim()) remove(k);
        },
      }),
      el("button", {
        type: "button",
        title: "Remove keyword",
        "aria-label": `Remove ${k.text}`,
        text: "✕",
        onclick: () => remove(k),
      }),
    );
    return item;
  }

  function render() {
    const keywords = getKeywords() ?? [];
    count.textContent = keywords.length ? `(${keywords.length})` : "";
    list.replaceChildren(...keywords.map(chip));
  }

  const addFromInput = () => {
    add(input.value);
    input.value = "";
  };
  input.addEventListener("keydown", (e) => {
    // While composing (e.g. Chinese or Japanese), Enter confirms the text rather
    // than adding it. Safari reports that Enter only through keyCode 229.
    if (e.key !== "Enter" || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    addFromInput();
  });
  // A one-line input drops line breaks, so split pasted lists here.
  input.addEventListener("paste", (e) => {
    const text = e.clipboardData?.getData("text") ?? "";
    if (!/[,\n\r]/.test(text)) return;
    e.preventDefault();
    add(text);
  });
  addButton.addEventListener("click", addFromInput);

  return { render };
}
