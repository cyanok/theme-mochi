import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import vm from "node:vm";

import { JSDOM } from "jsdom";
import { parse } from "yaml";

import { randomPost } from "../src/assets/js/random-post.ts";
import { articleShareUrl } from "../src/assets/js/share-links.ts";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const markup = await read("src/modules/quick-actions.html");
const source = stripTypeScriptTypes(await read("src/assets/js/quick-actions.ts"))
  .replace(/^import .*;\n/gm, "")
  .replace("export function", "function");
const tick = () => new Promise(setImmediate);

function fixture({ enabled = true, fine = true, search = true, article = true } = {}) {
  const dom = new JSDOM(
    `
    <header class="site-header" data-site-header><details data-menu><summary>账号</summary>
      <div class="menu-popover"><a href="/photos">图库</a><details data-menu><summary>子菜单</summary><a href="/nested">子链接</a></details></div>
    </details></header>
    <main id="main-content" tabindex="-1"><h1>页面</h1>
      <a href="/article">链接</a><img src="/picture.jpg" alt="测试"><video></video><audio></audio><canvas></canvas><iframe></iframe>
      <input><textarea></textarea><select></select><button>按钮</button><div contenteditable="true"><b>编辑</b></div>
      <div class="comments"><p>评论</p><div class="comment-body"></div></div>
      <shiki-code>代码插件</shiki-code><div class="mermaid">图形插件</div>
      <div data-native-context>原生区域</div>
      ${article ? '<div data-post-actions><button data-open-share>分享</button></div><a data-comment-jump href="#comments">评论入口</a><section id="comments"><div class="comment-body"></div></section>' : ""}
    </main>
    <div class="plugin-content"><p>插件</p></div>
    ${enabled ? markup : ""}`,
    { url: "https://mochi.test/article?tag=a#section", runScripts: "outside-only" },
  );
  const { window } = dom;
  const { document } = window;
  // Model top-layer visibility and layout only; native behavior is checked in Halo.
  const query = document.querySelector.bind(document);
  document.querySelector = (selector) =>
    query(selector.replaceAll(":popover-open", "[data-test-popover]"));
  window.matchMedia = () => ({ matches: fine });
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.HTMLElement.prototype.showPopover = function () {
    this.setAttribute("data-test-popover", "");
  };
  window.HTMLElement.prototype.hidePopover = function () {
    this.removeAttribute("data-test-popover");
  };
  window.HTMLElement.prototype.getBoundingClientRect = () => ({
    x: 0,
    y: 0,
    left: 0,
    right: 248,
    top: 0,
    bottom: 64,
    width: 248,
    height: 340,
  });
  window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
    this.querySelector("button")?.focus();
  };
  window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new window.Event("close"));
  };
  const calls = [];
  const menu = query("[data-quick-actions]");
  if (menu) {
    Object.assign(menu.dataset, {
      copied: "链接已复制",
      selectionCopied: "选中文字已复制",
      copySelection: "复制选中文字",
      copyLink: "复制链接地址",
      copyTextManual: "请手动复制以下文字",
      copyLinkManual: "请手动复制以下链接",
      empty: "暂无其他可浏览的文章",
      error: "暂时无法获取文章，请重试",
    });
    if (!article) menu.querySelector('[data-quick-action="comments"]').remove();
  }
  if (search)
    window.SearchWidget = {
      open: () => calls.push(["search", menu.hidden, document.activeElement.tagName]),
    };
  Object.assign(window, {
    searchAvailable: () => !!window.SearchWidget,
    searchOpen: () => false,
    openSearch: () => window.SearchWidget?.open(),
    articleShareUrl,
    randomPost: async () => null,
    showToast: (...args) => calls.push(["toast", ...args.slice(0, 2)]),
    testActions: {
      closeNavigation: () =>
        document.querySelectorAll("details").forEach((d) => {
          d.open = false;
        }),
      backToTop: () => calls.push(["top", menu.hidden]),
    },
  });
  query("[data-open-share]")?.addEventListener("click", () =>
    calls.push(["share", menu.hidden, document.activeElement.tagName]),
  );
  query("[data-comment-jump]")?.addEventListener("click", (e) => {
    e.preventDefault();
    calls.push(["comments", menu.hidden]);
  });
  vm.runInContext(source + ";initQuickActions(testActions);", dom.getInternalVMContext());
  const button = (action) => query(`[data-quick-action="${action}"]`);
  const context = (selector = "h1", options = {}) => {
    const event = new window.MouseEvent("contextmenu", {
      button: 2,
      bubbles: true,
      composed: true,
      cancelable: true,
      clientX: 1000,
      clientY: 700,
      ...options,
    });
    query(selector).dispatchEvent(event);
    return event;
  };
  const open = () => context("summary");
  const key = (key, options = {}) => {
    const event = new window.KeyboardEvent("keydown", {
      key,
      bubbles: true,
      cancelable: true,
      ...options,
    });
    document.activeElement.dispatchEvent(event);
    return event;
  };
  return { dom, window, document, menu, calls, button, open, context, key };
}

void test("总开关默认开启；显式关闭不提供入口、弹层或右键处理，也不查询文章", async () => {
  const settings = parse(await read("settings.yaml"));
  const setting = settings.spec.forms
    .find((form) => form.group === "basic")
    .formSchema.find((s) => s.name === "quick_actions_enabled");
  assert.equal(setting.value, true);
  const enabled = fixture({ enabled: setting.value });
  assert.equal(enabled.context().defaultPrevented, true);
  assert.equal(enabled.menu.hidden, false);
  enabled.window.close();
  // Missing fields use the documented default; an explicit false remains disabled.
  const shell = await read("src/modules/shell.html");
  assert.doesNotMatch(shell, /data-open-quick-actions/);
  assert.match(
    shell,
    /<th:block th:if="\$\{theme.config.basic\?\.quick_actions_enabled != false\}">\s*<th:block th:replace="~\{modules\/quick-actions :: controls\}"/,
  );
  assert.doesNotMatch(shell + markup, /postFinder\.random|postFinder\.list/);
  const f = fixture({ enabled: false });
  assert.equal(f.context().defaultPrevented, false);
  assert.equal(f.document.querySelector("[data-open-quick-actions]"), null);
  assert.deepEqual(f.calls, []);
  f.window.close();
});

void test("普通页面、按钮及文本字段可右键，保留媒体和不透明插件边界", () => {
  const f = fixture();
  for (const selector of [
    "video",
    "audio",
    "canvas",
    "iframe",
    "select",
    "shiki-code",
    ".mermaid",
    "[data-native-context]",
    ".plugin-content p",
  ])
    assert.equal(f.context(selector).defaultPrevented, false, selector);
  const host = f.document.createElement("third-party-editor");
  f.document.querySelector("main").append(host);
  const inner = host.attachShadow({ mode: "open" });
  inner.innerHTML = "<span>插件内部</span>";
  const event = new f.window.MouseEvent("contextmenu", {
    button: 2,
    bubbles: true,
    composed: true,
    cancelable: true,
  });
  inner.firstChild.dispatchEvent(event);
  assert.equal(event.defaultPrevented, false);
  assert.equal(f.context("main button").defaultPrevented, true);
  f.key("Escape");
  assert.equal(f.context(".comment-body").defaultPrevented, true);
  f.key("Escape");
  assert.equal(f.context(".comments p").defaultPrevented, true);
  f.key("Escape");
  assert.equal(f.context("body").defaultPrevented, true);
  f.key("Escape");
  assert.equal(f.context("h1", { shiftKey: true }).defaultPrevented, false);
  assert.equal(f.context("h1", { button: 0 }).defaultPrevented, false);
  assert.equal(f.context().defaultPrevented, true);
  assert.equal(f.menu.hidden, false);
  f.window.close();
  const mobile = fixture({ fine: false });
  assert.equal(mobile.context().defaultPrevented, false);
  mobile.open();
  assert.equal(mobile.menu.hidden, true);
  mobile.window.close();
});

void test("已开的导航允许右键，原生 dialog 和交互弹层保留原操作", () => {
  const f = fixture();
  f.document.querySelector("details").open = true;
  assert.equal(f.context("summary").defaultPrevented, true);
  assert.equal(f.document.querySelector("details").open, false);
  f.key("Escape");
  f.document.querySelector("dialog").showModal();
  assert.equal(f.context().defaultPrevented, false);
  f.open();
  assert.equal(f.menu.hidden, true);
  f.document.querySelector("dialog").close();
  const overlay = f.document.createElement("div");
  overlay.setAttribute("popover", "auto");
  overlay.setAttribute("data-test-popover", "");
  f.document.body.append(overlay);
  assert.equal(f.context().defaultPrevented, false);
  f.window.close();
});

void test("连续打开、键盘选项、Esc／Tab、外部点击与滚动正确关闭并恢复焦点", () => {
  const f = fixture();
  const origin = f.document.querySelector("summary");
  f.open();
  assert.equal(f.document.activeElement, f.menu, "右键打开时不预选任何操作");
  f.key("ArrowDown");
  assert.equal(f.document.activeElement, f.button("back"));
  f.key("ArrowRight");
  assert.equal(f.document.activeElement, f.button("reload"));
  f.key("ArrowRight");
  assert.equal(f.document.activeElement, f.button("top"));
  f.key("ArrowRight");
  assert.equal(f.document.activeElement, f.button("comments"));
  assert.equal(f.button("comments").closest(".quick-toolbar") !== null, true);
  f.key("ArrowRight");
  assert.equal(f.document.activeElement, f.button("back"));
  f.key("ArrowLeft");
  assert.equal(f.document.activeElement, f.button("comments"));
  f.key("End");
  assert.equal(f.document.activeElement, f.button("help"));
  f.key("ArrowDown");
  assert.equal(f.document.activeElement, f.button("back"));
  f.key("Home");
  f.key("ArrowUp");
  assert.equal(f.document.activeElement, f.button("help"));
  f.key("Escape");
  assert.equal(f.menu.hidden, true);
  assert.equal(f.document.activeElement, origin);
  f.open();
  assert.equal(f.key("Tab").defaultPrevented, false, "Tab 从恢复的入口继续自然焦点顺序");
  assert.equal(f.menu.hidden, true);
  f.context();
  f.context();
  assert.equal(f.document.querySelectorAll("[data-test-popover]").length, 1);
  f.context("h1", { shiftKey: true });
  assert.equal(f.menu.hidden, true);
  f.open();
  f.menu.dispatchEvent(new f.window.Event("scroll", { bubbles: false }));
  assert.equal(f.menu.hidden, false, "菜单内部滚动不关闭");
  f.document.dispatchEvent(new f.window.Event("scroll"));
  assert.equal(f.menu.hidden, true);
  f.open();
  f.document
    .querySelector("h1")
    .dispatchEvent(new f.window.Event("pointerdown", { bubbles: true }));
  assert.equal(f.menu.hidden, true);
  f.window.close();
});

void test("菜单窗口失焦后清除选项焦点，重新打开从未选中状态开始", () => {
  const f = fixture();
  f.open();
  f.key("ArrowRight");
  assert.equal(f.document.activeElement, f.button("back"));
  f.window.dispatchEvent(new f.window.Event("blur"));
  assert.equal(f.menu.hidden, true);
  assert.equal(f.menu.contains(f.document.activeElement), false);
  assert.equal(f.menu.querySelectorAll('[tabindex="0"]').length, 0);
  f.open();
  assert.equal(f.document.activeElement, f.menu);
  f.key("Enter");
  assert.equal(f.document.activeElement, f.menu, "未选中操作时 Enter 不触发后退");
  f.key("ArrowUp");
  assert.equal(f.document.activeElement, f.button("help"));
  f.context();
  assert.equal(f.document.activeElement, f.menu, "连续右键打开同样清除已有选项");
  assert.equal(f.menu.querySelectorAll('[tabindex="0"]').length, 0);
  const outside = f.document.querySelector("main button");
  outside.focus();
  assert.equal(f.menu.hidden, true);
  assert.equal(f.document.activeElement, outside, "移出菜单后不抢回外部焦点");
  f.window.close();
});

void test("搜索与评论条件以及搜索／帮助的焦点衔接", () => {
  const f = fixture();
  for (const action of ["search", "comments", "top"]) {
    f.open();
    f.button(action).click();
    assert.equal(f.menu.hidden, true);
  }
  assert.deepEqual(f.calls, [
    ["search", true, "SUMMARY"],
    ["comments", true],
    ["top", true],
  ]);
  f.open();
  f.button("help").click();
  const dialog = f.document.querySelector("#quick-help");
  assert.equal(dialog.open, true);
  assert.equal(f.menu.hidden, true);
  dialog.close();
  assert.equal(f.document.activeElement.tagName, "SUMMARY");
  f.document.querySelector("#comments").remove();
  f.open();
  assert.equal(f.button("comments").hidden, true);
  assert.equal(f.button("back").closest("[hidden]"), null);
  f.key("ArrowLeft");
  assert.equal(f.document.activeElement, f.button("top"), "没有有效评论区时只循环三个图标");
  f.window.close();
  const unavailable = fixture({ search: false, article: false });
  unavailable.open();
  assert.equal(unavailable.button("search").hidden, true);
  assert.equal(unavailable.button("share"), null);
  assert.equal(unavailable.button("comments"), null);
  unavailable.key("ArrowLeft");
  assert.equal(unavailable.document.activeElement, unavailable.button("top"));
  unavailable.window.close();
});

void test("链接复制仅有一套成功反馈；失败提供已选中的手动链接，关闭返回来源", async () => {
  const f = fixture();
  const copied = [];
  Object.defineProperty(f.window.navigator, "clipboard", {
    value: { writeText: async (url) => copied.push(url) },
  });
  f.open();
  f.button("copy").click();
  await tick();
  assert.deepEqual(copied, ["https://mochi.test/article?tag=a"]);
  assert.deepEqual(f.calls, [["toast", "链接已复制", "success"]]);
  f.window.navigator.clipboard.writeText = async () => {
    throw new Error("Denied");
  };
  f.menu.dataset.permalink = "/real-permalink";
  f.open();
  f.button("copy").click();
  await tick();
  const dialog = f.document.querySelector("#quick-copy");
  const input = dialog.querySelector("textarea");
  assert.equal(dialog.open, true);
  assert.equal(input.value, "https://mochi.test/real-permalink");
  assert.equal(input.selectionEnd - input.selectionStart, input.value.length);
  assert.equal(f.calls.length, 1, "失败恢复弹窗不再叠加 Toast");
  dialog.close();
  assert.equal(f.document.activeElement.tagName, "SUMMARY");
  let reject;
  f.window.navigator.clipboard.writeText = () =>
    new Promise((_, no) => {
      reject = no;
    });
  f.open();
  f.button("copy").click();
  f.open();
  f.button("help").click();
  reject(new Error("Late"));
  await tick();
  assert.equal(dialog.open, false, "迟到失败不能覆盖后来的帮助弹窗");
  f.window.close();
});

void test("选区仅提供复制，捕获原文字且失败可恢复多行文字", async () => {
  const f = fixture();
  const text = "第一行\n第二行";
  const heading = f.document.querySelector("h1");
  heading.textContent = text;
  const select = () => {
    const range = f.document.createRange();
    range.selectNodeContents(heading);
    f.window.getSelection().removeAllRanges();
    f.window.getSelection().addRange(range);
  };
  const copied = [];
  Object.defineProperty(f.window.navigator, "clipboard", {
    value: { writeText: async (value) => copied.push(value) },
  });
  select();
  assert.equal(f.context().defaultPrevented, true);
  assert.equal(f.menu.querySelector("[data-quick-selection]").hidden, false);
  assert.equal(f.button("search").hidden, false);
  assert.equal(f.button("search-selection"), null);
  f.window.getSelection().removeAllRanges();
  f.button("copy-selection").click();
  await tick();
  assert.deepEqual(copied, [text]);
  assert.deepEqual(f.calls, [["toast", "选中文字已复制", "success"]]);
  f.window.navigator.clipboard.writeText = async () => {
    throw new Error("Denied");
  };
  select();
  f.context();
  f.button("copy-selection").click();
  await tick();
  const dialog = f.document.querySelector("#quick-copy");
  assert.equal(dialog.open, true);
  assert.equal(dialog.querySelector("textarea").value, text);
  assert.equal(dialog.querySelector("h2").textContent, "复制选中文字");
  assert.equal(f.calls.filter(([kind]) => kind === "search").length, 0);
  dialog.close();
  f.window.getSelection().removeAllRanges();
  const range = f.document.createRange();
  range.selectNodeContents(f.document.querySelector(".comments p"));
  f.document.querySelector(".plugin-content").append(range.extractContents());
  range.selectNodeContents(f.document.querySelector(".plugin-content"));
  f.window.getSelection().addRange(range);
  assert.equal(f.context().defaultPrevented, false, "插件区域选区保留原操作");
  f.window.close();
});

void test("普通网页链接提供新标签页及原始地址复制，特殊链接和 Shift 保留原生", async () => {
  const f = fixture();
  const anchor = f.document.querySelector("main a");
  anchor.href = "https://example.org/page?tag=a#section";
  const opened = [];
  const copied = [];
  f.window.open = (...args) => opened.push(args);
  Object.defineProperty(f.window.navigator, "clipboard", {
    value: { writeText: async (value) => copied.push(value) },
  });
  assert.equal(f.context("main a").defaultPrevented, true);
  assert.equal(f.menu.querySelector("[data-quick-link]").hidden, false);
  assert.equal(f.button("copy").hidden, true, "目标地址替代当前页面链接");
  f.button("open-link").click();
  assert.deepEqual(opened, [[anchor.href, "_blank", "noopener,noreferrer"]]);
  f.context("main a");
  f.button("copy-link").click();
  await tick();
  assert.deepEqual(copied, [anchor.href]);
  assert.equal(f.context("main a", { shiftKey: true }).defaultPrevented, false);
  for (const href of ["mailto:hello@example.org", "tel:123", "javascript:void(0)"]) {
    anchor.href = href;
    assert.equal(f.context("main a").defaultPrevented, false);
  }
  anchor.href = "/file";
  anchor.download = "file";
  assert.equal(f.context("main a").defaultPrevented, false);
  f.context("h1");
  assert.equal(f.menu.querySelector("[data-quick-link]").hidden, true);
  assert.equal(f.button("copy").hidden, false);
  f.window.close();
});

void test("图片优先于包装链接，使用 currentSrc、复制失败可恢复；按钮头像不误判", async () => {
  const f = fixture();
  const image = f.document.querySelector("img");
  const anchor = f.document.querySelector("main a");
  anchor.append(image);
  const source = "https://cdn.example.org/picture@2x.jpg?size=large#image";
  Object.defineProperty(image, "currentSrc", { value: source, configurable: true });
  const opened = [];
  const copied = [];
  f.window.open = (...args) => opened.push(args);
  Object.defineProperty(f.window.navigator, "clipboard", {
    value: { writeText: async (value) => copied.push(value) },
  });
  f.context("img");
  assert.equal(f.menu.querySelector("[data-quick-image]").hidden, false);
  assert.equal(f.menu.querySelector("[data-quick-link]").hidden, true);
  assert.equal(f.button("copy").hidden, true);
  f.button("open-image").click();
  assert.deepEqual(opened, [[source, "_blank", "noopener,noreferrer"]]);
  f.context("img");
  f.button("copy-image").click();
  await tick();
  assert.deepEqual(copied, [source]);
  f.window.navigator.clipboard.writeText = async () => {
    throw new Error("Denied");
  };
  f.context("img");
  f.button("copy-image").click();
  await tick();
  const dialog = f.document.querySelector("#quick-copy");
  assert.equal(dialog.open, true);
  assert.equal(dialog.querySelector("textarea").value, source);
  dialog.close();
  for (const invalid of ["data:image/png;base64,abc", "blob:https://mochi.test/id", ""]) {
    Object.defineProperty(image, "currentSrc", { value: invalid });
    image.removeAttribute("src");
    assert.equal(f.context("img").defaultPrevented, false, invalid);
  }
  f.document.querySelector("summary").append(image);
  assert.equal(f.context("img").defaultPrevented, true, "头像是账号按钮的一部分");
  assert.equal(f.menu.querySelector("[data-quick-image]").hidden, true);
  assert.equal(f.button("copy").hidden, false);
  f.window.close();
});

void test("公开评论事件路径支持阅读、选区、链接、按钮、头像与编辑区，不透明组件仍保留原生", async () => {
  const f = fixture();
  const host = f.document.createElement("comment-widget");
  f.document.querySelector(".comment-body").append(host);
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML =
    '<p>评论内容</p><a href="/article#comment">评论链接</a><button>回复</button><img src="/avatar.png"><div contenteditable="true"><p>草稿</p></div><input><textarea></textarea><div role="dialog" aria-modal="true">弹窗</div>';
  const context = (element) => {
    const event = new f.window.MouseEvent("contextmenu", {
      button: 2,
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  };
  for (const selector of ["p", "a", "button", "img", "[contenteditable] p", "input", "textarea"]) {
    assert.equal(context(shadow.querySelector(selector)), true, selector);
    f.key("Escape");
  }
  for (const selector of ["[role=dialog]"]) {
    assert.equal(context(shadow.querySelector(selector)), false, selector);
  }
  const comment = shadow.querySelector("p");
  // Browsers can rescope the regular selection to the host. Read the composed
  // range only for the public comment root exposed by this contextmenu event.
  const originalSelection = f.document.getSelection;
  const copied = [];
  Object.defineProperty(f.window.navigator, "clipboard", {
    value: { writeText: async (text) => copied.push(text) },
  });
  f.document.getSelection = () => ({
    rangeCount: 0,
    toString: () => "评论内容",
    getComposedRanges: ({ shadowRoots }) => {
      assert.equal(shadowRoots.length, 1);
      assert.equal(shadowRoots[0], shadow);
      return [
        {
          startContainer: comment.firstChild,
          startOffset: 0,
          endContainer: comment.firstChild,
          endOffset: 4,
        },
      ];
    },
  });
  assert.equal(context(comment), true);
  assert.equal(f.menu.querySelector("[data-quick-selection]").hidden, false);
  f.button("copy-selection").click();
  await tick();
  assert.equal(copied.at(-1), "评论内容");
  f.document.getSelection = originalSelection;
  comment.addEventListener("contextmenu", (e) => e.preventDefault(), { once: true });
  context(comment);
  assert.equal(f.menu.hidden, true, "插件已处理事件时不抢占");
  const closed = f.document.createElement("comment-widget");
  host.parentElement.append(closed);
  const closedRoot = closed.attachShadow({ mode: "closed" });
  closedRoot.innerHTML = "<p>不透明内容</p>";
  assert.equal(context(closedRoot.firstChild), false);
  f.window.close();
});

void test("导航子菜单右键进入顶层且不向导航下方挪位，关闭返回可见主入口", () => {
  const f = fixture();
  f.document.querySelectorAll("details").forEach((d) => {
    d.open = true;
  });
  const nested = 'header a[href="/nested"]';
  f.document.querySelector(nested).focus();
  assert.equal(f.context(nested, { clientX: 180, clientY: 26 }).defaultPrevented, true);
  assert.equal(f.menu.hasAttribute("data-test-popover"), true);
  assert.equal(f.menu.style.getPropertyValue("--quick-y"), "30px");
  assert.equal(f.menu.style.getPropertyValue("--quick-floor"), "");
  assert.equal(f.document.querySelector("details[open]"), null);
  f.key("Escape");
  assert.equal(f.document.activeElement, f.document.querySelector("summary"));
  assert.equal(f.key("F10", { shiftKey: true }).defaultPrevented, false);
  assert.equal(f.key("ContextMenu").defaultPrevented, false);
  assert.equal(f.menu.hidden, true, "不额外注册键盘打开入口");
  f.window.close();
});

void test("文本字段右键保留草稿、选区和光标，密码不提供文字复制，原生专用控件不接管", async () => {
  const f = fixture();
  const copied = [];
  Object.defineProperty(f.window.navigator, "clipboard", {
    value: { writeText: async (text) => copied.push(text) },
  });
  for (const selector of ["input", "textarea"]) {
    const field = f.document.querySelector(selector);
    field.value = "before selected after";
    field.focus();
    field.setSelectionRange(7, 15, "backward");
    assert.equal(f.context(selector).defaultPrevented, true);
    assert.equal(f.menu.querySelector("[data-quick-selection]").hidden, false);
    f.button("copy-selection").click();
    await tick();
    assert.equal(copied.at(-1), "selected");
    assert.equal(f.document.activeElement, field);
    assert.equal(field.value, "before selected after");
    assert.equal(field.selectionStart, 7);
    assert.equal(field.selectionEnd, 15);
    assert.equal(field.selectionDirection, "backward");
    field.setSelectionRange(4, 4);
    f.context(selector);
    f.key("Escape");
    assert.equal(field.selectionStart, 4);
    assert.equal(field.selectionEnd, 4);
    f.context(selector, { shiftKey: true });
    assert.equal(f.menu.hidden, true);
  }
  const input = f.document.querySelector("input");
  input.type = "password";
  input.select();
  assert.equal(f.context("input").defaultPrevented, true);
  assert.equal(f.menu.querySelector("[data-quick-selection]").hidden, true);
  f.key("Escape");
  for (const type of ["file", "date", "color", "range"]) {
    input.type = type;
    assert.equal(f.context("input").defaultPrevented, false, type);
  }
  const editor = f.document.querySelector("[contenteditable]");
  editor.focus();
  const range = f.document.createRange();
  range.selectNodeContents(editor.firstChild);
  f.window.getSelection().removeAllRanges();
  f.window.getSelection().addRange(range);
  assert.equal(f.context("[contenteditable] b").defaultPrevented, true);
  f.window.getSelection().removeAllRanges();
  f.key("Escape");
  assert.equal(f.document.activeElement, editor);
  assert.equal(f.window.getSelection().toString(), "编辑");
  f.window.close();
});

void test("随机浏览空候选与请求失败均可恢复，不会重复发起待完成请求", async () => {
  const f = fixture();
  let count = 0;
  let finish;
  f.window.randomPost = () => {
    count++;
    return new Promise((resolve) => {
      finish = resolve;
    });
  };
  f.open();
  f.button("random").click();
  f.open();
  f.button("random").click();
  assert.equal(count, 1);
  finish(null);
  await tick();
  assert.deepEqual(f.calls[0], ["toast", "暂无其他可浏览的文章", "error"]);
  assert.equal(f.button("random").hasAttribute("aria-disabled"), false);
  f.window.randomPost = async () => {
    throw new Error("Network");
  };
  f.open();
  f.button("random").click();
  await tick();
  assert.deepEqual(f.calls[1], ["toast", "暂时无法获取文章，请重试", "error"]);
  f.window.close();
});

void test("随机文章每次只查询一至两条公开未隐藏文章，并在服务端排除当前文章", async () => {
  const requests = [];
  const request = async (url, options) => {
    const parsed = new URL(url);
    requests.push({ url: parsed, options });
    return {
      ok: true,
      json: async () => ({
        total: 5,
        items: [
          {
            metadata: { name: "other" },
            status: { permalink: `/real/${parsed.searchParams.get("page")}` },
          },
        ],
      }),
    };
  };
  const signal = new AbortController().signal;
  assert.equal(
    await randomPost("current", "https://mochi.test/post", signal, request, () => 0.99),
    "https://mochi.test/real/5",
  );
  assert.equal(requests.length, 2);
  for (const { url, options } of requests) {
    assert.equal(url.searchParams.get("size"), "1");
    assert.deepEqual(url.searchParams.getAll("fieldSelector"), [
      "spec.visible=PUBLIC",
      "status.hideFromList!=true",
      "metadata.name!=current",
    ]);
    assert.equal(url.searchParams.get("sort"), "metadata.name,asc");
    assert.equal(options.cache, "no-store");
    assert.equal(options.signal, signal);
  }
  requests.length = 0;
  assert.equal(
    await randomPost("", "https://mochi.test/", signal, request, () => 0),
    "https://mochi.test/real/1",
  );
  assert.equal(requests.length, 1);
});

void test("随机接口零文章、仅当前文章、并发删除、失败和无效链接不导航", async () => {
  const signal = new AbortController().signal;
  const page = (body) => async () => ({ ok: true, json: async () => body });
  const base = "https://mochi.test/";
  assert.equal(await randomPost("current", base, signal, page({ total: 0, items: [] })), null);
  assert.equal(
    await randomPost(
      "current",
      base,
      signal,
      page({
        total: 1,
        items: [{ metadata: { name: "current" }, status: { permalink: "/current" } }],
      }),
    ),
    null,
  );
  assert.equal(
    await randomPost("current", base, signal, page({ total: 2, items: [] }), () => 0.9),
    null,
  );
  await assert.rejects(randomPost("", base, signal, async () => ({ ok: false })));
  await assert.rejects(randomPost("", base, signal, page({ total: "bad", items: [] })));
  await assert.rejects(
    randomPost(
      "",
      base,
      signal,
      page({
        total: 1,
        items: [{ metadata: { name: "other" }, status: { permalink: "javascript:alert(1)" } }],
      }),
    ),
  );
});
