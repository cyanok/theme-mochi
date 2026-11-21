/// <reference types="node" />

import { readFileSync } from "node:fs";

const collection = JSON.parse(
  readFileSync(
    new URL("../node_modules/@iconify-json/mingcute/icons.json", import.meta.url),
    "utf8",
  ),
) as { icons: Record<string, { body: string }> };

// 固定图标在构建时内联；不把整套图标或替换脚本发送到访客浏览器。
export function inlineIcons(html: string): string {
  const result = html.replace(
    /<svg([^>]*?)\sdata-mingcute="([a-z0-9-]+)"([^>]*)>\s*<\/svg\s*>/g,
    (_, before: string, name: string, after: string) => {
      const icon = collection.icons[name];
      if (!icon) throw new Error(`Unknown MingCute icon: ${name}`);
      return `<svg${before}${after} class="mingcute" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">${icon.body}</svg>`;
    },
  );
  if (result.includes("data-mingcute=")) throw new Error("Unprocessed MingCute placeholder");
  return result;
}
