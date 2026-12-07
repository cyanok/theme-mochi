import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import vm from "node:vm";

import { JSDOM } from "jsdom";

import { highlightCode } from "../../src/assets/js/code-highlight.ts";
import { soundConfirmation } from "../../src/assets/js/sound.ts";
import { showToast } from "../../src/assets/js/toast.ts";
import { mountToasts } from "../helpers/toast-fixture.mjs";

const sourceCode = stripTypeScriptTypes(
  await readFile(new URL("../../src/assets/js/code-blocks.ts", import.meta.url), "utf8"),
)
  .replace(/^import .*;\n/gm, "")
  .replace("export function", "function");
function initCodeBlocks(root, loadHighlight = async () => ({ highlightCode })) {
  vm.runInNewContext(sourceCode + ";initCodeBlocks(root, loadHighlight);", {
    loadHighlight,
    soundConfirmation,
    showToast,
    root,
  });
}

await test("code highlighting preserves exact text and copies only code, including escaped markup", async () => {
  const { window } = new JSDOM(
    '<html lang="zh-CN"><div class="prose"><pre><code class="language-js"></code></pre></div></html>',
  );
  const root = window.document.querySelector(".prose");
  const toast = mountToasts(window);
  const code = root.querySelector("code");
  const source = 'const tag = "<img src=x onerror=alert(1)>";\nconsole.log(tag);\n';
  code.textContent = source;
  let copied;
  let requests = 0;
  let finishCopy;
  Object.defineProperty(window.navigator, "clipboard", {
    value: {
      writeText: async (text) => {
        requests++;
        copied = text;
        await new Promise((resolve) => {
          finishCopy = resolve;
        });
      },
    },
  });
  initCodeBlocks(root);
  initCodeBlocks(root);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(code.textContent, source);
  assert.ok(code.querySelector(".hljs-keyword"));
  assert.equal(code.querySelector("img"), null);
  assert.equal(root.querySelectorAll(".code-block").length, 1);
  assert.match(root.querySelector(".code-footer").textContent, /js2 行UTF-8/);
  const button = root.querySelector("button");
  button.focus();
  button.click();
  button.click();
  assert.equal(requests, 1, "复制期间阻止重复请求");
  assert.equal(button.disabled, false, "不能通过禁用原生按钮丢失焦点");
  assert.equal(button.getAttribute("aria-disabled"), "true");
  finishCopy();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(copied, source);
  toast.frame();
  assert.equal(toast.message.textContent, "代码已复制");
  assert.equal(root.querySelector('[role="status"]'), null);
  assert.equal(window.document.activeElement, button);
  assert.equal(button.hasAttribute("aria-disabled"), false);
  window.close();
});

await test("结构与复制不等待高亮下载，失败后保持原文和可用控制", async () => {
  const { window } = new JSDOM(
    '<div class="prose"><pre><code class="language-js">const n = 1;\n</code></pre></div>',
  );
  const root = window.document.querySelector(".prose");
  let reject;
  initCodeBlocks(
    root,
    () =>
      new Promise((_resolve, fail) => {
        reject = fail;
      }),
  );
  assert.equal(root.querySelector("code").textContent, "const n = 1;\n");
  assert.ok(root.querySelector(".code-copy"));
  assert.ok(root.querySelector(".code-footer"));
  assert.equal(root.querySelector("code").children.length, 0);
  reject(new Error("Chunk unavailable"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(root.querySelector("code").textContent, "const n = 1;\n");
  assert.equal(root.querySelector(".code-copy").disabled, false);
  window.close();
});

await test("unsupported languages remain plain, plugin-owned blocks stay intact, and copy rejection is announced", async () => {
  const { window } = new JSDOM(`<div class="prose">
    <pre><code class="language-unknown">abc &lt;tag&gt;</code></pre>
    <pre><code>plain text</code></pre>
    <pre><code class="language-mermaid">graph TD</code></pre>
    <shiki-code><pre><code>plugin</code></pre></shiki-code>
    <pre><code class="hljs"><span>highlighted</span></code></pre>
    <pre><code class="nohighlight">excluded</code></pre>
  </div>`);
  const root = window.document.querySelector(".prose");
  const toast = mountToasts(window);
  const mermaid = root.querySelector(".language-mermaid").parentElement.outerHTML;
  Object.defineProperty(window.navigator, "clipboard", {
    value: {
      writeText: async () => {
        throw new Error("Denied");
      },
    },
  });
  initCodeBlocks(root);
  assert.equal(root.querySelectorAll(".code-block").length, 2);
  assert.equal(root.querySelector(".language-unknown").textContent, "abc <tag>");
  assert.equal(root.querySelector(".language-unknown").children.length, 0);
  assert.equal(root.querySelector(".language-mermaid").parentElement.outerHTML, mermaid);
  assert.equal(root.querySelector("shiki-code").innerHTML, "<pre><code>plugin</code></pre>");
  root.querySelector("button").click();
  await new Promise((resolve) => setImmediate(resolve));
  toast.frame();
  assert.match(toast.message.textContent, /Copy failed/);
  assert.equal(
    root.querySelector(".language-unknown").textContent,
    "abc <tag>",
    "失败后原代码仍可手动选择",
  );
  assert.equal(root.querySelector("button").disabled, false);
  window.close();
});
