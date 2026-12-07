import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";

import { JSDOM } from "jsdom";

const source = stripTypeScriptTypes(
  await readFile(new URL("../../src/assets/js/search.ts", import.meta.url), "utf8"),
).replaceAll("export function", "function");
function fixture({ entry = true, available = true } = {}) {
  const dom = new JSDOM(
    `<main tabindex="-1"><h1>正文</h1>${entry ? "<button data-search>搜索</button>" : ""}<input><textarea></textarea><div contenteditable="true"><b>编辑</b></div><div class="comment-body">插件</div><search-modal></search-modal><dialog>弹窗</dialog></main>`,
    { runScripts: "outside-only" },
  );
  const { window } = dom;
  const modal = window.document.querySelector("search-modal");
  let opens = 0;
  let preparations = 0;
  modal.open = false;
  modal.close = () => {
    modal.open = false;
  };
  if (available)
    window.SearchWidget = {
      open() {
        opens++;
        modal.open = true;
      },
    };
  window.beforeOpen = () => preparations++;
  window.eval(`${source}\ninitSearchShortcut(window.beforeOpen);`);
  const key = (selector = "h1", options = {}) => {
    const event = new window.KeyboardEvent("keydown", {
      key: "f",
      ctrlKey: true,
      bubbles: true,
      composed: true,
      cancelable: true,
      ...options,
    });
    window.document.querySelector(selector).dispatchEvent(event);
    return event;
  };
  return { dom, window, modal, key, calls: () => ({ opens, preparations }) };
}

void test("Ctrl/⌘+F 首次打开搜索，再按关闭并放行浏览器，长按不反复打开", () => {
  const f = fixture();
  assert.equal(f.key().defaultPrevented, true);
  assert.equal(f.modal.open, true);
  assert.deepEqual(f.calls(), { opens: 1, preparations: 1 });
  assert.equal(f.key("search-modal", { repeat: true }).defaultPrevented, true);
  assert.equal(f.modal.open, true);
  assert.equal(f.key("search-modal").defaultPrevented, false);
  assert.equal(f.modal.open, false);
  assert.equal(f.key("h1", { ctrlKey: false, metaKey: true }).defaultPrevented, true);
  assert.equal(f.key("search-modal", { ctrlKey: false, metaKey: true }).defaultPrevented, false);
  assert.deepEqual(f.calls(), { opens: 2, preparations: 2 });
  f.window.close();
});

void test("搜索插件或入口缺失、输入／插件／dialog 与非约定按键保留原行为", () => {
  for (const options of [{ entry: false }, { available: false }]) {
    const f = fixture(options);
    assert.equal(f.key().defaultPrevented, false);
    assert.equal(f.calls().opens, 0);
    f.window.close();
  }
  const f = fixture();
  const close = f.modal.close;
  f.modal.close = undefined;
  assert.equal(f.key().defaultPrevented, false);
  f.modal.close = close;
  for (const selector of [
    "input",
    "textarea",
    "[contenteditable] b",
    ".comment-body",
    "search-modal",
  ])
    assert.equal(f.key(selector).defaultPrevented, false, selector);
  for (const options of [
    { altKey: true },
    { shiftKey: true },
    { ctrlKey: false },
    { metaKey: true },
    { isComposing: true },
    { repeat: true },
  ])
    assert.equal(f.key("h1", options).defaultPrevented, false);
  f.window.document.querySelector("dialog").open = true;
  assert.equal(f.key().defaultPrevented, false);
  assert.equal(f.calls().opens, 0);
  f.window.close();
});
