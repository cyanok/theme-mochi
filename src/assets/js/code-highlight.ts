import hljs from "highlight.js/lib/common";

export function highlightCode(blocks: { code: HTMLElement; source: string; language: string }[]) {
  for (const { code, source, language } of blocks) {
    if (!hljs.getLanguage(language)) continue;
    // Only theme-owned plain text is passed in; highlight.js escapes source markup.
    code.innerHTML = hljs.highlight(source, { language, ignoreIllegals: true }).value;
  }
}
