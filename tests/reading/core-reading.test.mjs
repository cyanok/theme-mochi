import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

import { initAppearance } from "../../src/assets/js/appearance.ts";
import { initFloatingTools } from "../../src/assets/js/floating-tools.ts";
import { initNavigation } from "../../src/assets/js/navigation.ts";
import { initPageGeometry } from "../../src/assets/js/page-geometry.ts";
import { canAccessConsole } from "../../src/assets/js/permissions.ts";
import { showToast } from "../../src/assets/js/toast.ts";
import { mountToasts } from "../helpers/toast-fixture.mjs";

const paginationSource = stripTypeScriptTypes(
  await readFile(new URL("../../src/assets/js/pagination.ts", import.meta.url), "utf8"),
).replace(/^import .*;\n/gm, "");
const { paginationTarget } = await import(
  `data:text/javascript,${encodeURIComponent(paginationSource)}`
);
const scrollbarSource = stripTypeScriptTypes(
  await readFile(new URL("../../src/assets/js/sheet-scrollbar.ts", import.meta.url), "utf8"),
);
const scrollbarModule = `data:text/javascript,${encodeURIComponent(scrollbarSource)}`;
const drawerSource = stripTypeScriptTypes(
  await readFile(new URL("../../src/assets/js/reading-drawer.ts", import.meta.url), "utf8"),
).replace('"./sheet-scrollbar"', JSON.stringify(scrollbarModule));
const drawerModule = `data:text/javascript,${encodeURIComponent(drawerSource)}`;
const navigationMotionSource = stripTypeScriptTypes(
  await readFile(new URL("../../src/assets/js/navigation-motion.ts", import.meta.url), "utf8"),
);
const navigationMotionModule = `data:text/javascript,${encodeURIComponent(navigationMotionSource)}`;
const readingSource = stripTypeScriptTypes(
  await readFile(new URL("../../src/assets/js/reading.ts", import.meta.url), "utf8"),
)
  .replace('"./reading-drawer"', JSON.stringify(drawerModule))
  .replace('"./navigation-motion"', JSON.stringify(navigationMotionModule));
const { followAnchor, initReading } = await import(
  `data:text/javascript,${encodeURIComponent(readingSource)}`
);

const head = await readFile(new URL("../../src/partials/head.html", import.meta.url), "utf8");
const bootstrap = head.match(/<script[^>]*>([\s\S]*?)<\/script>/)[1];
const countUpScript = (
  await readFile(new URL("../../src/partials/count-up.html", import.meta.url), "utf8")
).match(/<script>([\s\S]*?)<\/script>/)[1];

await test("分页跳转拒绝无效输入，原样保留 Halo 路径和查询", () => {
  for (const value of ["", " ", "0", "-1", "2.5", "1e2", "4x", "25", "99999999999999999"]) {
    assert.equal(paginationTarget(value, 24, "/", "/page/MOCHI_PAGE"), null);
  }
  for (const base of [
    "",
    "/archives/2026/01",
    "/categories/a%2Fb",
    "/tags/中文",
    "/authors/cyan",
    "/moments",
  ]) {
    const query = "?tag=a%2Fb&size=2&lang=en&literal=MOCHI_PAGE";
    const first = `${base || "/"}${query}`;
    assert.deepEqual(paginationTarget(" 002 ", 24, first, `${base}/page/MOCHI_PAGE${query}`), {
      page: 2,
      url: `${base}/page/2${query}`,
    });
    assert.deepEqual(paginationTarget("1", 24, first, `${base}/page/MOCHI_PAGE${query}`), {
      page: 1,
      url: first,
    });
  }
});

async function paginationFixture(t) {
  const { JSDOM } = await import("jsdom");
  const dom = new JSDOM(
    `<button id="outside">Outside</button><div data-page-jump hidden data-page="2" data-total="24" data-first-url="/moments?tag=a%2Fb" data-page-url="/moments/page/MOCHI_PAGE?tag=a%2Fb" data-invalid="请输入 1 至 24 的整数页码"><form novalidate><div class="page-jump-field" inert><input></div><button aria-expanded="false">跳转</button></form><p class="page-jump-error"></p></div>`,
    { runScripts: "outside-only" },
  );
  t.after(() => dom.window.close());
  const { window } = dom;
  const document = window.document;
  const navigations = [];
  const toast = mountToasts(window);
  window.showToast = showToast;
  const source = paginationSource.replaceAll("export function", "function");
  window.eval(`${source}\nwindow.startPagination = initPagination;`);
  window.startPagination((url) => navigations.push(url));
  const form = document.querySelector("form");
  const input = document.querySelector("input");
  const button = form.querySelector("button");
  const field = document.querySelector(".page-jump-field");
  const error = document.querySelector(".page-jump-error");
  const submit = () =>
    form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  return { window, document, form, input, button, field, error, submit, navigations, toast };
}

await test("激活分页跳转聚焦输入，Escape回焦，重开保留草稿", async (t) => {
  const f = await paginationFixture(t);
  assert.equal(f.document.querySelector("[data-page-jump]").hidden, false);
  f.button.focus();
  f.submit();
  assert.equal(f.document.activeElement, f.input, "在首次激活内同步聚焦，允许系统唤起数字键盘");
  f.form.dispatchEvent(new f.window.PointerEvent("pointerleave", { pointerType: "touch" }));
  assert.equal(f.field.inert, false);
  assert.equal(f.button.getAttribute("aria-expanded"), "true");
  f.input.value = "12";
  f.input.dispatchEvent(new f.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(f.document.activeElement, f.button);
  assert.equal(f.field.inert, true);
  assert.equal(f.button.getAttribute("aria-expanded"), "false");
  f.submit();
  assert.equal(f.document.activeElement, f.input);
  assert.equal(f.input.value, "12");
  assert.deepEqual(f.navigations, []);
  // WebKit moves focus outside the form at mousedown if the button does not take focus.
  const press = new f.window.MouseEvent("mousedown", { bubbles: true, cancelable: true });
  if (f.button.dispatchEvent(press)) f.document.querySelector("#outside").focus();
  f.button.click();
  assert.deepEqual(f.navigations, ["/moments/page/12?tag=a%2Fb"]);
});

await test("分页输入展开后立即取消时不延迟抢回焦点", async (t) => {
  const f = await paginationFixture(t);
  f.button.focus();
  f.submit();
  f.button.dispatchEvent(new f.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  f.toast.frame();
  assert.equal(f.document.activeElement, f.button);
  assert.equal(f.field.inert, true);
  assert.equal(f.toast.host.hidden, true);
});

await test("分页跳转以共享Toast提示无效页码，编辑清除错误，当前页不重新加载", async (t) => {
  const f = await paginationFixture(t);
  f.submit();
  f.toast.frame();
  assert.equal(f.toast.host.hidden, true, "首次展开输入不提示错误");
  for (const value of ["", "0", "25", "1.5", "abc"]) {
    f.input.value = value;
    f.submit();
    f.toast.frame();
    assert.equal(f.input.getAttribute("aria-invalid"), "true");
    assert.equal(f.document.activeElement, f.input);
    assert.match(f.error.textContent, /1 至 24/);
    assert.equal(f.toast.host.hidden, false);
    assert.equal(f.toast.host.dataset.kind, "error");
    assert.equal(f.toast.message.textContent, f.error.textContent);
    assert.equal(f.document.querySelectorAll("[data-toast]").length, 1);
  }
  assert.deepEqual(f.navigations, []);
  f.input.value = "2";
  f.input.dispatchEvent(new f.window.Event("input"));
  f.toast.advance(150);
  assert.equal(f.toast.host.hidden, true, "编辑时清理本次错误Toast");
  assert.equal(f.error.textContent, "");
  assert.equal(f.input.hasAttribute("aria-invalid"), false);
  f.submit();
  assert.deepEqual(f.navigations, []);
  assert.equal(f.document.activeElement, f.button);
  assert.equal(f.field.inert, true);
});

await test("分页在视口内时可直接键入页码并回车，不抢其他控件的数字键", async (t) => {
  const f = await paginationFixture(t);
  const root = f.form.parentElement;
  const key = (target, value) =>
    target.dispatchEvent(
      new f.window.KeyboardEvent("keydown", { key: value, bubbles: true, cancelable: true }),
    );
  root.getBoundingClientRect = () => ({ top: -50, bottom: -10 });
  key(f.document.body, "3");
  assert.equal(f.input.value, "");
  root.getBoundingClientRect = () => ({ top: 80, bottom: 150 });
  key(f.document.querySelector("#outside"), "3");
  assert.equal(f.input.value, "");
  key(f.document.body, "3");
  assert.equal(f.document.activeElement, f.input);
  assert.equal(f.input.value, "3");
  key(f.input, "Enter");
  assert.deepEqual(f.navigations, ["/moments/page/3?tag=a%2Fb"]);
});

await test("悬浮已展开的空页码一次提交即提示，无需先点击输入框", async (t) => {
  const f = await paginationFixture(t);
  f.form.dispatchEvent(new f.window.PointerEvent("pointerenter", { pointerType: "mouse" }));
  f.submit();
  f.toast.frame();
  assert.equal(f.toast.host.hidden, false);
  assert.match(f.toast.message.textContent, /1 至 24/);
  assert.equal(f.document.activeElement, f.input);
  assert.equal(f.input.getAttribute("aria-invalid"), "true");
  assert.deepEqual(f.navigations, []);
});

await test("鼠标预览不抢焦点，输入聚焦时不收起，触控需要激活", async (t) => {
  const f = await paginationFixture(t);
  const enter = (pointerType) =>
    f.form.dispatchEvent(new f.window.PointerEvent("pointerenter", { pointerType }));
  enter("touch");
  assert.equal(f.form.classList.contains("is-open"), false);
  const before = f.document.activeElement;
  enter("mouse");
  assert.equal(f.form.classList.contains("is-open"), true);
  assert.equal(f.document.activeElement, before);
  f.form.dispatchEvent(new f.window.PointerEvent("pointerleave", { pointerType: "mouse" }));
  assert.equal(f.field.inert, true);
  enter("mouse");
  f.input.focus();
  f.form.dispatchEvent(new f.window.PointerEvent("pointerleave", { pointerType: "mouse" }));
  assert.equal(f.field.inert, false);
  f.input.dispatchEvent(
    new f.window.FocusEvent("focusout", { bubbles: true, relatedTarget: null }),
  );
  assert.equal(f.field.inert, false, "提交按钮未接收焦点时仍可完成点击");
  f.document.querySelector("#outside").focus();
  assert.equal(f.field.inert, true);
  enter("mouse");
  f.document
    .querySelector("#outside")
    .dispatchEvent(new f.window.PointerEvent("pointerdown", { bubbles: true }));
  assert.equal(f.field.inert, true);
});

async function countUpPage(
  t,
  {
    enters = true,
    reduced = false,
    motion = "full",
    hidden = false,
    late = false,
    io = true,
    local = false,
  } = {},
) {
  const { JSDOM } = await import("jsdom");
  const dom = new JSDOM('<html lang="en"><body></body></html>', { runScripts: "outside-only" });
  const { window } = dom;
  const { document } = window;
  if (local) {
    document.body.innerHTML = '<dl data-count-group="3"><script></script></dl>';
    Object.defineProperty(document, "currentScript", { value: document.querySelector("script") });
  }
  document.documentElement.dataset.motion = motion;
  t.after(() => window.close());
  Object.defineProperty(document, "readyState", { get: () => (late ? "complete" : "loading") });
  Object.defineProperty(document, "hidden", { get: () => hidden });
  const media = Object.assign(new window.EventTarget(), { matches: reduced });
  window.matchMedia = () => media;
  let now = 0;
  let next = 0;
  const frames = new Map();
  window.performance.now = () => now;
  window.requestAnimationFrame = (fn) => {
    frames.set(++next, fn);
    return next;
  };
  window.cancelAnimationFrame = (id) => frames.delete(id);
  // Keep JSDOM's automatic DCL separate from the deliberately streamed test document.
  let parsed;
  const listen = document.addEventListener.bind(document);
  document.addEventListener = (event, fn, options) => {
    if (event === "DOMContentLoaded") parsed = fn;
    else listen(event, fn, options);
  };
  const observed = new Set();
  let intersect;
  window.IntersectionObserver = io
    ? class {
        constructor(callback) {
          intersect = callback;
        }
        observe(node) {
          observed.add(node);
        }
        unobserve(node) {
          observed.delete(node);
        }
        disconnect() {
          observed.clear();
        }
      }
    : undefined;
  // The existing head bootstrap decides top reload before CountUp's first frame.
  window.requestAnimationFrame(() => {
    if (enters) document.documentElement.classList.add("count-up-entry");
  });
  window.eval(countUpScript);
  const flush = async () => {
    await Promise.resolve();
    await Promise.resolve();
  };
  return {
    window,
    document,
    observed,
    frames,
    async row(
      values = [130, 2, 3],
      { top = 100, attach = true, prefix = "", suffix = " views", size = 3 } = {},
    ) {
      const group = document.createElement("p");
      group.dataset.countGroup = String(size);
      group.getBoundingClientRect = () => ({ top, bottom: top + 20 });
      for (const value of values) {
        const node = document.createElement("span");
        node.dataset.count = String(value);
        node.dataset.countFormat = `${prefix}MOCHI_COUNT${suffix}`;
        node.textContent = `${prefix}${new Intl.NumberFormat("en").format(value)}${suffix}`;
        group.append(node);
      }
      if (attach) document.body.append(group);
      await flush();
      return group;
    },
    async paint(time) {
      now = time;
      const callbacks = [...frames.values()];
      frames.clear();
      callbacks.forEach((fn) => fn(time));
      await flush();
    },
    async enter(group, isIntersecting = true) {
      if (observed.has(group)) intersect([{ target: group, isIntersecting }]);
      await flush();
    },
    clock(time) {
      now = time;
    },
    async reduce() {
      media.matches = true;
      media.dispatchEvent(new window.Event("change"));
      await flush();
    },
    async hide() {
      hidden = true;
      document.dispatchEvent(new window.Event("visibilitychange"));
      await flush();
    },
    async restore() {
      hidden = false;
      document.dispatchEvent(new window.Event("visibilitychange"));
      await flush();
    },
    parsed: () => parsed?.(),
    flush,
  };
}

await test("卡片计数在首次绘制前准备，真实语义与终值占位不随动画改变", async (t) => {
  const page = await countUpPage(t);
  const row = await page.row([12345, 1, 0]);
  const original = [...row.children].map((n) => n.textContent);
  await page.paint(0);
  assert.equal(row.dataset.countState, "pending");
  assert.deepEqual(
    [...row.querySelectorAll(".sr-only")].map((n) => n.textContent),
    original.slice(0, 2),
  );
  assert.equal(row.children[2].textContent, "0 views");
  assert.equal(row.querySelector(".count-up-reserve").textContent, "12,345");
  assert.equal(
    row.querySelector(".count-up-digits").closest('[aria-hidden="true"]') !== null,
    true,
  );
  await page.enter(row);
  await page.paint(350);
  const intermediate = Number(
    row.querySelector(".count-up-digits").textContent.replaceAll(",", ""),
  );
  assert.ok(intermediate > 0 && intermediate < 12345);
  assert.equal(row.querySelector(".sr-only").textContent, original[0]);
  assert.equal(row.querySelector(".count-up-reserve").textContent, "12,345");
  await page.paint(700);
  assert.deepEqual(
    [...row.children].map((n) => n.textContent),
    original,
  );
  assert.equal(row.querySelector(".count-up-digits"), null);
  await page.enter(row);
  assert.equal(page.frames.size, 0);
  assert.equal(row.dataset.countState, "done");
});

await test("晚到HTML与屏外统计首次入场播放；已曝光的不完整统计不归零补播", async (t) => {
  const page = await countUpPage(t);
  await page.paint(0);
  const row = await page.row([50, 2], { top: 100 });
  assert.equal(row.querySelector(".count-up-digits"), null);
  await page.paint(16);
  const third = (await page.row([3], { attach: false })).firstElementChild;
  row.append(third);
  await page.flush();
  assert.equal(row.querySelector(".count-up-digits"), null);
  const offscreen = await page.row([90, 8, 2], { top: 2000, prefix: "Read ", suffix: " times" });
  assert.equal(offscreen.dataset.countState, "pending");
  assert.equal(page.frames.size, 0, "屏外准备后不空跑rAF");
  await page.enter(offscreen);
  await page.paint(300);
  assert.equal(offscreen.dataset.countState, "running");
  assert.equal(offscreen.querySelector(".sr-only").textContent, "Read 90 times");
  await page.paint(800);
  assert.equal(offscreen.firstElementChild.textContent, "Read 90 times");
});

await test("不允许入场、减少动效、隐藏、迟到脚本和缺少IO均保持SSR终值", async (t) => {
  for (const options of [
    { enters: false },
    { reduced: true },
    { motion: "reduced" },
    { hidden: true },
    { late: true },
    { io: false },
  ]) {
    await t.test(JSON.stringify(options), async (t) => {
      const page = await countUpPage(t, options);
      const row = await page.row();
      await page.paint(0);
      assert.equal(row.firstElementChild.textContent, "130 views");
      assert.equal(row.querySelector(".count-up-digits"), null);
      assert.equal(page.observed.size, 0);
      assert.equal(page.frames.size, 0);
    });
  }
});

await test("分批解析的第三项单位未完成时不改写任何计数，完成后整组同时准备", async (t) => {
  const page = await countUpPage(t);
  await page.paint(0);
  const row = await page.row([50, 2, 3], { attach: false });
  row.lastElementChild.textContent = "3 vi";
  page.document.body.append(row);
  await page.flush();
  assert.equal(row.querySelector(".count-up-digits"), null);
  row.lastElementChild.append("ews");
  await page.flush();
  assert.equal(row.querySelectorAll(".count-up-digits").length, 3);
  assert.equal(row.dataset.countState, "pending");
});

await test("侧栏四项完整后一起准备，隐藏时不运行，首次显示后仅播放一次", async (t) => {
  const page = await countUpPage(t);
  await page.paint(0);
  const row = await page.row([12345, 12, 0], { top: 2000, size: 4, suffix: "" });
  assert.equal(row.querySelector(".count-up-digits"), null, "尚缺第四项，不提前修改");
  row.append((await page.row([4], { attach: false, suffix: "" })).firstElementChild);
  await page.flush();
  assert.equal(row.dataset.countState, "pending");
  await page.paint(16);
  await page.enter(row, false);
  assert.equal(page.frames.size, 0, "隐藏侧栏不运行数字动画");
  const original = ["12,345", "12", "0", "4"];
  await page.enter(row);
  await page.paint(350);
  assert.equal(row.dataset.countState, "running");
  assert.deepEqual(
    [...row.children].map((n) => n.querySelector(".sr-only")?.textContent ?? n.textContent),
    original,
  );
  await page.paint(800);
  assert.deepEqual(
    [...row.children].map((n) => n.textContent),
    original,
  );
  await page.enter(row, false);
  await page.enter(row);
  assert.equal(page.frames.size, 0, "再次显示不重播");
});

await test("减少动效、隐藏与pagehide结束运行和屏外待播，恢复不重播", async (t) => {
  for (const cancel of ["reduce", "hide", "pagehide"]) {
    await t.test(cancel, async (t) => {
      const page = await countUpPage(t);
      const row = await page.row();
      const pending = await page.row([90, 2, 3, 4], { top: 2000, size: 4, suffix: "" });
      await page.paint(0);
      await page.enter(row);
      await page.paint(200);
      if (cancel === "pagehide") page.window.dispatchEvent(new page.window.Event("pagehide"));
      else await page[cancel]();
      assert.equal(row.firstElementChild.textContent, "130 views");
      assert.equal(pending.firstElementChild.textContent, "90");
      assert.equal(page.frames.size, 0);
      assert.equal(page.observed.size, 0);
      await page.restore();
      await page.enter(row);
      assert.equal(page.frames.size, 0);
    });
  }
});

await test("解析结束后新增业务节点不被计数动画接管", async (t) => {
  const page = await countUpPage(t);
  await page.paint(0);
  page.parsed();
  const row = await page.row();
  assert.equal(row.querySelector(".count-up-digits"), null);
  assert.equal(row.firstElementChild.textContent, "130 views");
});

await test("写作总数在解析后到齐，只有本组首次可见时递增", async (t) => {
  const page = await countUpPage(t, { local: true });
  const totals = page.document.querySelector("dl");
  await page.paint(0);
  page.parsed();
  const unrelated = await page.row();
  const values = await page.row([12, 12345, 0], { attach: false, suffix: "" });
  totals.append(...values.children);
  await page.flush();
  assert.equal(unrelated.dataset.countState, undefined);
  assert.equal(totals.dataset.countState, "pending");
  assert.deepEqual(
    [...totals.querySelectorAll(".sr-only")].map((n) => n.textContent),
    ["12", "12,345"],
  );
  assert.equal(totals.lastElementChild.textContent, "0");
  await page.enter(totals);
  await page.paint(350);
  const visits = Number(
    totals.querySelectorAll(".count-up-digits")[1].textContent.replaceAll(",", ""),
  );
  assert.ok(visits > 0 && visits < 12345);
  await page.paint(700);
  assert.equal(totals.dataset.countState, "done");
  assert.equal(totals.querySelectorAll("[data-count]")[1].textContent, "12,345");
  await page.enter(totals);
  assert.equal(page.frames.size, 0);
});

await test("相交回调晚于当前帧时间戳时计数保持0，不产生负数", async (t) => {
  const page = await countUpPage(t);
  const row = await page.row();
  await page.paint(0);
  page.clock(120);
  await page.enter(row);
  await page.paint(100);
  assert.equal(row.querySelector(".count-up-digits").textContent, "0");
  await page.paint(820);
  assert.equal(row.firstElementChild.textContent, "130 views");
});

await test("目录正常初始化不显示无脚本提示，只有完成扫描且无标题才显示空状态", async (t) => {
  const { JSDOM } = await import("jsdom");
  const template = await readFile(
    new URL("../../src/modules/reading.html", import.meta.url),
    "utf8",
  );
  const dom = new JSDOM(`<article id="article-content"><h2>已有标题</h2></article>${template}`, {
    runScripts: "outside-only",
  });
  const { window } = dom;
  // This case exercises TOC generation without the modal lifecycle.
  window.document.querySelector("#reading-dialog").remove();
  const empty = window.document.querySelector("[data-toc-empty]");
  empty.dataset.emptyText = "没有标题";
  assert.equal(empty.hidden, true);
  assert.ok(
    window.document.querySelector("noscript").textContent.includes("reading.tocRequiresJs") ||
      window.document.querySelector("noscript p")?.getAttribute("th:text") ===
        "#{reading.tocRequiresJs}",
  );
  installGlobals(t, {
    document: window.document,
    HTMLElement: window.HTMLElement,
    matchMedia: () => Object.assign(new EventTarget(), { matches: true }),
  });
  initReading(() => {}, { matches: true });
  assert.equal(empty.hidden, true);
  assert.equal(window.document.querySelector("[data-toc-list] a").textContent, "已有标题");
  window.document.querySelector("#article-content").replaceChildren();
  window.document.querySelector("[data-toc-list]").replaceChildren();
  initReading(() => {}, { matches: true });
  assert.equal(empty.hidden, false);
  assert.equal(empty.textContent, "没有标题");
  window.close();
});
// 只模拟 head 脚本使用的浏览器边界；页面布局、原生焦点和插件仍由 Halo 验收。
function renderHead({
  type = "navigate",
  hash = "",
  scroll = 0,
  width = 1024,
  state = null,
  preference = null,
  systemDark = false,
  defaultScheme = "system",
  blocked = false,
} = {}) {
  const classes = new Set();
  const properties = new Map();
  const root = {
    dataset: {},
    classList: { add: (name) => classes.add(name) },
    style: {
      setProperty: (name, value) => properties.set(name, value),
      removeProperty(name) {
        if (name === "min-height") delete this.minHeight;
      },
    },
  };
  const document = Object.assign(new EventTarget(), { documentElement: root });
  const window = Object.assign(new EventTarget(), {
    scrollTo: () => assert.fail("布局恢复不应接管浏览器滚动坐标"),
  });
  const frames = [];
  const source = bootstrap.replace(
    /(\/\*\[\[\$\{theme\.config\.basic\?\.color_scheme[^\n]*?\*\/)\s*"system"/,
    (_, expression) => `${expression} ${JSON.stringify(defaultScheme)}`,
  );
  const context = {
    document,
    window,
    innerWidth: width,
    innerHeight: 800,
    scrollY: scroll,
    requestAnimationFrame: (callback) => frames.push(callback),
    performance: { getEntriesByType: () => [{ type }] },
    history: { state, scrollRestoration: "auto" },
    location: { hash },
    localStorage: {
      getItem() {
        if (blocked) throw new Error("Storage blocked");
        return preference;
      },
    },
    matchMedia: () => ({ matches: systemDark }),
  };
  runInNewContext(source, context);
  return {
    root,
    classes,
    properties,
    document,
    context,
    paint(scrollY = scroll) {
      context.scrollY = scrollY;
      frames.splice(0).forEach((callback) => callback());
    },
    scrollTo(scrollY) {
      context.scrollY = scrollY;
      window.dispatchEvent(new Event("scroll"));
    },
  };
}

const renderScheme = (options) => renderHead(options).root.dataset.colorScheme;

await test("明暗操作名称跟随目标模式，并同步点击、系统与跨页偏好", (t) => {
  const root = { dataset: { colorScheme: "dark", defaultScheme: "system" } };
  const buttons = Array.from({ length: 2 }, () =>
    Object.assign(new EventTarget(), {
      dataset: { lightLabel: "浅色模式", darkLabel: "深色模式" },
      setAttribute(name, value) {
        this[name] = value;
      },
    }),
  );
  const media = Object.assign(new EventTarget(), { matches: true });
  const window = new EventTarget();
  const saved = new Map();
  const bindings = {
    document: Object.assign(new EventTarget(), {
      documentElement: root,
      querySelectorAll: () => buttons,
    }),
    window,
    localStorage: {
      getItem: (key) => saved.get(key),
      setItem: (key, value) => saved.set(key, value),
    },
    matchMedia: () => media,
  };
  for (const [key, value] of Object.entries(bindings)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  initAppearance(() => {});
  const assertAction = (label) => {
    for (const button of buttons) {
      assert.equal(button["aria-label"], label);
      assert.equal(button.title, label);
    }
  };
  assertAction("浅色模式");
  buttons[0].dispatchEvent(new Event("click"));
  assert.equal(root.dataset.colorScheme, "light");
  assert.equal(saved.get("mochi.color-scheme"), "light");
  assertAction("深色模式");
  bindings.document.dispatchEvent(
    new CustomEvent("mochi:scheme-select", { detail: { choice: "dark" } }),
  );
  assert.equal(root.dataset.schemeChoice, "dark");
  bindings.document.dispatchEvent(
    new CustomEvent("mochi:scheme-select", { detail: { choice: "light" } }),
  );
  assert.equal(root.dataset.colorScheme, "light");
  media.dispatchEvent(Object.assign(new Event("change"), { matches: true }));
  assert.equal(root.dataset.colorScheme, "light");
  window.dispatchEvent(
    Object.assign(new Event("storage"), { key: "mochi.color-scheme", newValue: null }),
  );
  assertAction("浅色模式");
  media.dispatchEvent(Object.assign(new Event("change"), { matches: false }));
  assertAction("深色模式");
});

await test("首屏在无访客偏好时跟随系统，访客选择优先", () => {
  assert.equal(renderScheme({ systemDark: true }), "dark");
  assert.equal(renderScheme({ systemDark: false }), "light");
  assert.equal(renderScheme({ preference: "light", systemDark: true }), "light");
  assert.equal(renderScheme({ preference: "dark", systemDark: false }), "dark");
});
await test("存储抛错及无效偏好不阻断首屏，后台固定模式优先于系统", () => {
  assert.equal(renderScheme({ blocked: true, systemDark: true }), "dark");
  assert.equal(renderScheme({ preference: "invalid", systemDark: true }), "dark");
  assert.equal(renderScheme({ defaultScheme: "light", systemDark: true }), "light");
  assert.equal(renderScheme({ defaultScheme: "dark", systemDark: false }), "dark");
});
await test("Console 入口保持 Halo 的超级角色与多角色判据", () => {
  const blocked = {
    metadata: {
      name: "subscriber",
      annotations: { "rbac.authorization.halo.run/disallow-access-console": "true" },
    },
  };
  const allowed = { metadata: { name: "editor" } };
  assert.equal(canAccessConsole([blocked]), false);
  assert.equal(canAccessConsole([blocked, blocked]), false);
  assert.equal(canAccessConsole([blocked, allowed]), true);
  assert.equal(canAccessConsole([]), true);
  assert.equal(canAccessConsole([blocked, { metadata: { name: "super-role" } }]), true);
});

await test("运行天数覆盖闰日、未来日期和非法日期", async () => {
  const { runningDays } = await import("../../src/assets/js/site-days.ts");
  const today = new Date(2024, 2, 1);
  assert.equal(runningDays("2024-02-28", today), 2);
  assert.equal(runningDays("2024-03-01", today), 0);
  assert.equal(runningDays("2024-03-02", today), null);
  assert.equal(runningDays("2024-02-30", today), null);
  assert.equal(runningDays("", today), null);
});
await test("普通导航及顶部刷新有局部入场，恢复与锚点访问不重播", () => {
  // 每行代表一个导航条件，不再交叉枚举与该条件无关的历史字段。
  for (const [type, scroll, hash, enters] of [
    ["navigate", 0, "", true],
    ["reload", 0, "", true],
    ["reload", 800, "", false],
    ["back_forward", 0, "", false],
    ["back_forward", 800, "", false],
    ["navigate", 0, "#chapter", false],
    ["reload", 0, "#chapter", false],
    ["back_forward", 0, "#chapter", false],
  ]) {
    const page = renderHead({ type, scroll, hash });
    page.paint();
    assert.equal(page.classes.has("js"), true);
    assert.equal(
      page.classes.has("count-up-entry"),
      enters,
      JSON.stringify({ type, scroll, hash }),
    );
  }
});

function installGlobals(t, values) {
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  for (const [key, value] of Object.entries(values)) {
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  t.after(() => {
    for (const key of Object.keys(values)) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
      else delete globalThis[key];
    }
  });
}

await test("分页输入不触发浮动工具避让，普通输入和正文编辑仍触发", async (t) => {
  const { JSDOM } = await import("jsdom");
  const dom = new JSDOM(
    '<input id="regular"><textarea></textarea><div data-page-jump><input id="page"></div><button>Outside</button>',
  );
  t.after(() => dom.window.close());
  const { window } = dom;
  const { document } = window;
  installGlobals(t, { window, document, HTMLElement: window.HTMLElement });
  initFloatingTools({ matches: false }, (action) => action());
  for (const [selector, editing] of [
    ["#regular", true],
    ["#page", false],
    ["textarea", true],
    ["button", false],
  ]) {
    document.querySelector(selector).focus();
    assert.equal(document.documentElement.classList.contains("editing"), editing, selector);
  }
});

await test("浮动工具区分页面缩放与键盘压缩，缩放后仍能避让键盘", (t) => {
  const classes = new Set();
  const viewport = Object.assign(new EventTarget(), { height: 844, scale: 1 });
  const document = Object.assign(new EventTarget(), {
    documentElement: {
      classList: {
        toggle(name, enabled) {
          if (enabled) classes.add(name);
          else classes.delete(name);
        },
      },
    },
    querySelectorAll: () => [],
    querySelector: () => null,
  });
  installGlobals(t, { document, window: { innerHeight: 844, visualViewport: viewport } });
  initFloatingTools({ matches: false }, (action) => action());
  for (const [scale, height, keyboardOpen] of [
    [1, 844, false],
    [2, 422, false],
    [3, 844 / 3, false],
    [1, 500, true],
    [2, 250, true],
    [2, 422, false],
    [1, 844, false],
  ]) {
    Object.assign(viewport, { scale, height });
    viewport.dispatchEvent(new Event("resize"));
    assert.equal(classes.has("keyboard-open"), keyboardOpen, `scale=${scale}, height=${height}`);
  }
});

await test("页脚底部进入视口时收起浮动工具，离开后按滚动阈值恢复回顶焦点", (t) => {
  const attributes = new Set();
  const button = Object.assign(new EventTarget(), { inert: true });
  const footer = {};
  let notifyIntersection;
  installGlobals(t, {
    scrollY: 800,
    window: {},
    document: Object.assign(new EventTarget(), {
      documentElement: {
        toggleAttribute(name, enabled) {
          if (enabled) attributes.add(name);
          else attributes.delete(name);
        },
      },
      querySelectorAll: () => [button],
      querySelector: () => footer,
    }),
    IntersectionObserver: class {
      constructor(notify) {
        notifyIntersection = notify;
      }
      observe(target) {
        assert.equal(target, footer);
      }
    },
  });
  const tools = initFloatingTools({ matches: false }, (action) => action());
  tools.updateScroll();
  assert.equal(button.inert, false);
  // 尺寸或内容变化也会触发相交回调，不依赖一次新的滚动事件。
  notifyIntersection([{ isIntersecting: false }, { isIntersecting: true }]);
  assert.equal(attributes.has("data-footer-visible"), true);
  assert.equal(button.inert, true);
  notifyIntersection([{ isIntersecting: true }, { isIntersecting: false }]);
  assert.equal(attributes.has("data-footer-visible"), false);
  assert.equal(button.inert, false);
  globalThis.scrollY = 400;
  tools.updateScroll();
  assert.equal(button.inert, true);
});

// Real DOM/events with controlled geometry and frame time; native modal, layout
// and trusted touch streams require separate browser/device verification.
async function readingFixture(
  t,
  {
    contentHeight = 1400,
    reduced = false,
    headingsHtml = '<h2 id="one">第一章</h2><h3 id="two">第二章</h3><h2 id="three">第三章</h2>',
  } = {},
) {
  const { JSDOM } = await import("jsdom");
  const template = await readFile(
    new URL("../../src/modules/reading.html", import.meta.url),
    "utf8",
  );
  const dom = new JSDOM(`<article id="article-content">${headingsHtml}</article>${template}`, {
    url: "https://mochi.test/article",
  });
  const { window } = dom;
  const { document } = window;
  window.innerWidth = 390;
  window.innerHeight = 844;
  const desktop = Object.assign(new window.EventTarget(), { matches: false });
  const motion = Object.assign(new window.EventTarget(), { matches: reduced });
  let now = 0;
  let nextId = 0;
  const frames = new Map();
  installGlobals(t, {
    document,
    window,
    HTMLElement: window.HTMLElement,
    Element: window.Element,
    MutationObserver: window.MutationObserver,
    ResizeObserver: class {
      observe() {}
    },
    history: window.history,
    matchMedia: () => desktop,
    getComputedStyle: () => ({ paddingBottom: "0", borderTopWidth: "1", borderBottomWidth: "0" }),
    performance: { now: () => now },
    requestAnimationFrame: (callback) => {
      frames.set(++nextId, callback);
      return nextId;
    },
    cancelAnimationFrame: (id) => frames.delete(id),
  });
  const dialog = document.querySelector("#reading-dialog");
  const tools = document.querySelector("#reading-tools");
  const panels = document.querySelector(".reading-panels");
  const list = document.querySelector("[data-toc-list]");
  const opener = document.querySelector("[data-open-reading]");
  const closer = dialog.querySelector("[data-close-dialog]");
  const toggle = dialog.querySelector("[data-reading-expand]");
  toggle.dataset.expandLabel = "展开";
  toggle.dataset.collapseLabel = "收起";
  dialog.showModal = () => {
    dialog.open = true;
    // Model a browser that initially focuses the first visible control in showModal().
    dialog.tabIndex = -1;
    closer.focus();
  };
  dialog.close = () => {
    dialog.open = false;
  }; // native close notification may arrive later
  dialog.getBoundingClientRect = () => ({
    top:
      window.innerHeight - Math.min(parseFloat(dialog.style.height) || 0, window.innerHeight - 16),
    height: Math.min(parseFloat(dialog.style.height) || 0, window.innerHeight - 16),
    width: 390,
    left: 0,
    right: 390,
    bottom: window.innerHeight,
  });
  const captures = new Set();
  dialog.setPointerCapture = (id) => captures.add(id);
  dialog.hasPointerCapture = (id) => captures.has(id);
  dialog.releasePointerCapture = (id) => captures.delete(id);
  Object.defineProperty(dialog.querySelector("[data-reading-drag]"), "offsetHeight", { value: 72 });
  panels.firstElementChild.getBoundingClientRect = () => ({ height: contentHeight });
  Object.defineProperty(panels, "clientHeight", {
    get: () => Math.max(0, parseFloat(dialog.style.height) - 73),
  });
  Object.defineProperty(panels, "scrollHeight", {
    get: () => Math.max(panels.clientHeight, contentHeight),
  });
  let listScroll = 0;
  Object.defineProperty(panels, "scrollTop", {
    get: () => listScroll,
    set: (value) => {
      listScroll = Math.max(0, Math.min(contentHeight - panels.clientHeight, value));
    },
  });
  panels.getBoundingClientRect = () => ({ top: 0, bottom: panels.clientHeight });
  Object.defineProperty(list, "clientHeight", {
    get: () => (desktop.matches ? 100 : dialog.open ? contentHeight : 0),
  });
  list.getBoundingClientRect = () => ({ top: 0, bottom: list.clientHeight });
  let readingOffset = 0;
  const headings = [...document.querySelectorAll("#article-content :is(h2,h3,h4,h5,h6)")];
  const focusOrder = [];
  headings.forEach((heading, index) => {
    heading.getBoundingClientRect = () => ({ top: index * 300 - readingOffset });
    heading.scrollIntoView = () => focusOrder.push(heading.id);
  });
  const reading = initReading(() => {}, motion);
  const links = [...list.querySelectorAll("a")];
  links.forEach((link, index) => {
    link.getBoundingClientRect = () => ({
      top: index * 200 - (desktop.matches ? list.scrollTop : panels.scrollTop),
      bottom: index * 200 + 44 - (desktop.matches ? list.scrollTop : panels.scrollTop),
    });
  });
  reading.updateScroll();
  t.after(() => window.close());
  return {
    window,
    document,
    dialog,
    tools,
    panels,
    list,
    opener,
    closer,
    toggle,
    desktop,
    motion,
    links,
    reading,
    captures,
    focusOrder,
    advance(ms = 300) {
      now += ms;
      const pending = [...frames.values()];
      frames.clear();
      pending.forEach((callback) => callback(now));
    },
    open() {
      opener.focus();
      opener.click();
    },
    scrollTo(value) {
      readingOffset = value;
      reading.updateScroll();
    },
    pointer(type, y, { target = panels, dt = 30, x = 100 } = {}) {
      now += dt;
      const event = new window.MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientY: y,
        clientX: x,
        button: 0,
      });
      Object.defineProperties(event, {
        pointerId: { value: 1 },
        pointerType: { value: "touch" },
        isPrimary: { value: true },
        timeStamp: { value: now },
      });
      target.dispatchEvent(event);
      return event;
    },
  };
}

await test("目录退出完成后才归还同一节点、解除模态并定位，重开与断点保持当前项可见", async (t) => {
  const f = await readingFixture(t);
  f.scrollTo(600);
  assert.equal(f.links[2].getAttribute("aria-current"), "location");
  f.open();
  f.advance();
  assert.equal(f.tools.parentElement.hasAttribute("data-reading-slot"), true);
  assert.ok(f.dialog.hasAttribute("data-entering"));
  f.window.dispatchEvent(new f.window.Event("resize"));
  assert.ok(f.dialog.hasAttribute("data-entering"));
  assert.ok(f.links[2].getBoundingClientRect().bottom <= f.panels.clientHeight);
  assert.equal(f.document.activeElement, f.dialog);
  f.window.history.replaceState({ foreign: true }, "");
  f.links[1].click();
  assert.equal(f.dialog.open, true);
  assert.ok(f.document.documentElement.classList.contains("drawer-open"));
  assert.deepEqual(f.focusOrder, []);
  f.advance(100);
  assert.equal(f.dialog.open, true);
  f.advance(100);
  assert.equal(f.dialog.open, false);
  assert.equal(f.tools.closest("dialog"), null);
  assert.equal(f.document.activeElement.id, "two");
  assert.deepEqual(f.focusOrder, ["two"]);
  assert.deepEqual(f.window.history.state, { foreign: true });
  assert.equal(f.window.location.hash, "#two");
  f.open();
  f.advance();
  f.panels.scrollTop = 900;
  f.closer.click();
  f.advance();
  assert.equal(f.document.activeElement, f.opener);
  f.open();
  f.advance();
  assert.ok(f.links[2].getBoundingClientRect().top >= 0);
  f.desktop.matches = true;
  f.desktop.dispatchEvent(new f.window.Event("change"));
  assert.equal(f.dialog.open, false);
  assert.equal(f.tools.closest("dialog"), null);
  assert.ok(!f.document.documentElement.classList.contains("drawer-open"));
  assert.ok(f.links[2].getBoundingClientRect().bottom <= f.list.clientHeight);
});

await test("底部面板先展开再滚动，下滑先回列表顶部再收起，拖动不触发链接", async (t) => {
  const f = await readingFixture(t);
  f.open();
  f.advance();
  assert.equal(parseFloat(f.dialog.style.height), 422);
  f.pointer("pointerdown", 700, { target: f.links[0] });
  const browserPan = new f.window.Event("touchmove", { bubbles: true, cancelable: true });
  Object.defineProperty(browserPan, "touches", { value: [{ clientX: 100, clientY: 675 }] });
  f.links[0].dispatchEvent(browserPan);
  assert.equal(browserPan.defaultPrevented, true);
  const pinch = new f.window.Event("touchmove", { bubbles: true, cancelable: true });
  Object.defineProperty(pinch, "touches", {
    value: [
      { clientX: 100, clientY: 675 },
      { clientX: 190, clientY: 670 },
    ],
  });
  f.links[0].dispatchEvent(pinch);
  assert.equal(pinch.defaultPrevented, false);
  f.pointer("pointermove", 400);
  assert.equal(parseFloat(f.dialog.style.height), 722);
  assert.equal(f.panels.scrollTop, 0);
  f.pointer("lostpointercapture", 400, { target: f.links[0] });
  f.pointer("pointermove", 200);
  assert.equal(parseFloat(f.dialog.style.height), 828);
  assert.equal(f.panels.scrollTop, 94);
  f.pointer("pointerup", 200, { dt: 130 });
  const click = new f.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 });
  f.links[0].dispatchEvent(click);
  assert.ok(click.defaultPrevented);
  assert.equal(f.window.location.hash, "");
  f.pointer("pointerdown", 200);
  f.pointer("pointermove", 250);
  assert.equal(f.panels.scrollTop, 44);
  assert.equal(parseFloat(f.dialog.style.height), 828);
  f.pointer("pointermove", 350, { dt: 150 });
  assert.equal(f.panels.scrollTop, 0);
  assert.equal(parseFloat(f.dialog.style.height), 772);
  f.pointer("pointerup", 350, { dt: 130 });
  f.advance();
  assert.equal(parseFloat(f.dialog.style.height), 422);
  assert.equal(f.dialog.open, true);
  assert.equal(f.captures.size, 0);
});

await test("短目录可拖到全高查看折叠下级，收起后保留各章节原来的选择", async (t) => {
  const f = await readingFixture(t, {
    contentHeight: 180,
    headingsHtml: "<h2>A</h2><h3>A1</h3><h2>B</h2><h3>B1</h3><h4>B2</h4>",
  });
  const groups = [...f.list.querySelectorAll(".toc-toggle")];
  f.open();
  f.advance();
  groups[0].click();
  f.advance();
  assert.deepEqual(
    groups.map((group) => group.getAttribute("aria-expanded")),
    ["true", "false", "false"],
  );
  assert.equal(f.toggle.getAttribute("aria-disabled"), "false");
  f.pointer("pointerdown", 720, { target: f.links[0] });
  f.pointer("pointermove", 180);
  f.pointer("pointerup", 180, { dt: 130 });
  f.advance();
  assert.equal(parseFloat(f.dialog.style.height), 828);
  assert.ok(f.dialog.hasAttribute("data-expanded"));
  assert.equal(f.list.querySelectorAll(".toc-children[hidden]").length, 0);
  assert.ok(groups.every((group) => group.hidden));
  const track = f.panels.nextElementSibling;
  f.panels.dispatchEvent(new f.window.Event("scroll"));
  assert.equal(track.hidden, true, "展开后内容无溢出");
  f.toggle.click();
  f.advance();
  assert.equal(f.dialog.hasAttribute("data-expanded"), false);
  assert.equal(parseFloat(f.dialog.style.height), 253);
  assert.deepEqual(
    groups.map((group) => group.getAttribute("aria-expanded")),
    ["true", "false", "false"],
  );
});

await test("停靠区分轻拉、慢下拉与快速下甩；取消手势和连续关闭重开不留锁", async (t) => {
  const f = await readingFixture(t);
  const header = f.dialog.querySelector("h2");
  f.open();
  f.advance();
  f.pointer("pointerdown", 450, { target: header });
  f.pointer("pointermove", 460);
  f.pointer("pointerup", 460, { dt: 130 });
  f.advance();
  assert.equal(f.dialog.open, true);
  assert.equal(parseFloat(f.dialog.style.height), 422);
  f.toggle.click();
  f.advance();
  f.pointer("pointerdown", 60, { target: header });
  f.pointer("pointermove", 120, { dt: 150 });
  f.pointer("pointercancel", 120);
  f.advance();
  assert.equal(parseFloat(f.dialog.style.height), 828);
  f.pointer("pointerdown", 60, { target: header });
  f.pointer("pointermove", 150);
  f.pointer("lostpointercapture", 150, { target: f.dialog });
  f.advance();
  assert.equal(parseFloat(f.dialog.style.height), 828, "面板本身失去捕获才取消拖动");
  f.pointer("pointerdown", 60, { target: header });
  f.pointer("pointermove", 150, { dt: 45 });
  f.pointer("pointerup", 150, { dt: 1 });
  assert.equal(f.dialog.open, true);
  f.advance(80);
  const interrupted = f.dialog.style.transform;
  f.opener.click();
  assert.equal(f.dialog.style.transform, interrupted);
  f.advance();
  assert.equal(f.dialog.open, true);
  assert.equal(parseFloat(f.dialog.style.height), 828);
  f.toggle.click();
  f.advance();
  f.pointer("pointerdown", 450, { target: header });
  f.pointer("pointermove", 600, { dt: 300 });
  f.pointer("pointerup", 600, { dt: 130 });
  f.advance();
  assert.equal(f.dialog.open, false);
  assert.equal(f.captures.size, 0);
  assert.ok(!f.document.documentElement.classList.contains("drawer-open"));
});

await test("短目录自然收缩、短横屏提高初始高度，减少动效立即退出且迟到 close 不破坏重开", async (t) => {
  const f = await readingFixture(t, {
    contentHeight: 80,
    reduced: true,
    headingsHtml: "<h2>第一章</h2><h2>第二章</h2>",
  });
  f.open();
  assert.equal(parseFloat(f.dialog.style.height), 153);
  assert.equal(f.dialog.hasAttribute("data-entering"), false);
  assert.equal(f.toggle.getAttribute("aria-disabled"), "true");
  const cancel = new f.window.Event("cancel", { cancelable: true });
  f.dialog.dispatchEvent(cancel);
  assert.ok(cancel.defaultPrevented);
  assert.equal(f.dialog.open, false);
  f.open();
  f.dialog.dispatchEvent(new f.window.Event("close"));
  assert.equal(f.tools.closest("dialog"), f.dialog);
  f.window.innerWidth = 640;
  f.window.innerHeight = 360;
  f.window.dispatchEvent(new f.window.Event("resize"));
  assert.equal(f.dialog.dataset.presentation, "sheet");
  assert.equal(parseFloat(f.dialog.style.height), 153);
  f.closer.click();
  assert.equal(f.document.activeElement, f.opener);
});

await test("长目录的短横屏、平板变换及关闭中 resize 正确清理", async (t) => {
  const f = await readingFixture(t);
  f.window.innerWidth = 640;
  f.window.innerHeight = 360;
  f.open();
  f.advance();
  assert.equal(parseFloat(f.dialog.style.height), 270);
  f.toggle.focus();
  f.window.innerWidth = 768;
  f.window.innerHeight = 900;
  f.window.dispatchEvent(new f.window.Event("resize"));
  assert.equal(f.dialog.dataset.presentation, "card");
  assert.equal(f.toggle.hidden, true);
  assert.equal(f.document.activeElement, f.closer);
  f.closer.click();
  f.advance(50);
  f.window.dispatchEvent(new f.window.Event("resize"));
  assert.equal(f.dialog.open, false);
  assert.ok(!f.document.documentElement.classList.contains("drawer-open"));
  assert.equal(f.tools.closest("dialog"), null);
});

await test("子章节逐级默认折叠，箭头不跳转；当前子章节自动展开父级且保留手动折叠", async (t) => {
  const f = await readingFixture(t, {
    headingsHtml:
      '<h2 id="a">父章</h2><h3 id="b">子章</h3><h4 id="c">孙章</h4><h2 id="d">下一章</h2><h4 id="e">跳级标题</h4>',
  });
  const groups = [...f.list.querySelectorAll(".toc-children")];
  const toggles = [...f.list.querySelectorAll(".toc-toggle")];
  assert.equal(groups.length, 3);
  assert.ok(groups.every((group) => group.hidden));
  toggles[0].click();
  assert.equal(groups[0].hidden, false);
  assert.equal(groups[1].hidden, true);
  assert.equal(f.window.location.hash, "");
  assert.equal(toggles[0].getAttribute("aria-controls"), groups[0].id);
  f.scrollTo(600);
  assert.equal(groups[0].hidden, false);
  assert.equal(groups[1].hidden, false);
  assert.equal(groups[2].hidden, true);
  assert.equal(f.links[2].getAttribute("aria-current"), "location");
  toggles[0].click();
  assert.equal(groups[0].hidden, true);
  f.reading.updateScroll();
  assert.equal(groups[0].hidden, true);
  f.open();
  f.advance();
  assert.equal(groups[0].hidden, false);
  assert.equal(groups[1].hidden, false);
  assert.ok(f.links[2].getBoundingClientRect().bottom <= f.panels.clientHeight);
  f.desktop.matches = true;
  f.desktop.dispatchEvent(new f.window.Event("change"));
  assert.ok(groups.every((group) => !group.hidden));
  assert.equal(f.dialog.open, false);
  f.desktop.matches = false;
  f.desktop.dispatchEvent(new f.window.Event("change"));
  assert.equal(groups[0].hidden, false);
  assert.equal(groups[1].hidden, false);
  assert.equal(groups[2].hidden, true);
});
await test("阅读锚点保留完整历史条目，并保留修饰键及非主键的原生行为", (t) => {
  const calls = [];
  const history = {
    state: { foreign: { keep: true }, mochiScroll: { height: 2400 } },
    replaceState(state, title, hash) {
      calls.push({ state, title, hash });
    },
  };
  installGlobals(t, { history });
  for (const hash of ["#chapter", "#comments"]) {
    let focused = 0;
    const event = new Event("click", { cancelable: true });
    Object.assign(event, { button: 0 });
    followAnchor(event, hash, () => focused++);
    assert.equal(event.defaultPrevented, true);
    assert.equal(focused, 1);
    assert.deepEqual(calls.at(-1).state, history.state);
    assert.equal(calls.at(-1).hash, hash);
  }
  for (const modifier of [
    { ctrlKey: true },
    { metaKey: true },
    { shiftKey: true },
    { altKey: true },
    { button: 1 },
  ]) {
    const event = new Event("click", { cancelable: true });
    Object.assign(event, { button: 0, ...modifier });
    followAnchor(event, "#chapter", () => assert.fail("Native click must not move focus"));
    assert.equal(event.defaultPrevented, false);
  }
  assert.equal(calls.length, 2);
});

await test("移动菜单从内部移焦到开关后点击能关闭，离开区域与断点变化仍关闭", (t) => {
  // Only the two navigation controls are modeled; dialog and native focus remain browser checks.
  class Control extends EventTarget {
    attributes = new Map();
    children = [];
    classList = {
      values: new Set(),
      add(value) {
        this.values.add(value);
      },
      remove(value) {
        this.values.delete(value);
      },
      contains(value) {
        return this.values.has(value);
      },
    };
    contains(target) {
      return target === this || this.children.includes(target);
    }
    setAttribute(key, value) {
      this.attributes.set(key, value);
    }
  }
  const menu = new Control();
  const button = new Control();
  const child = new Control();
  menu.children.push(child);
  const media = Object.assign(new EventTarget(), { matches: false });
  installGlobals(t, {
    Node: Control,
    matchMedia: () => media,
    document: {
      querySelectorAll: () => [],
      querySelector: (selector) => (selector === "#site-navigation" ? menu : button),
    },
  });
  initNavigation(() => {});
  const moveFocus = (relatedTarget) => {
    const event = new Event("focusout");
    Object.assign(event, { relatedTarget });
    menu.dispatchEvent(event);
  };
  button.dispatchEvent(new Event("click"));
  moveFocus(child);
  assert.equal(menu.classList.contains("is-open"), true);
  moveFocus(button);
  button.dispatchEvent(new Event("click"));
  assert.equal(menu.classList.contains("is-open"), false);
  assert.equal(button.attributes.get("aria-expanded"), "false");
  button.dispatchEvent(new Event("click"));
  moveFocus(new Control());
  assert.equal(menu.classList.contains("is-open"), false);
  button.dispatchEvent(new Event("click"));
  media.matches = true;
  media.dispatchEvent(new Event("change"));
  assert.equal(menu.classList.contains("is-open"), false);
});

await test("桌面导航悬停保留嵌套路径，移出和移焦关闭，触屏与移动端仍点击", async (t) => {
  const { JSDOM } = await import("jsdom");
  const { window } = new JSDOM(
    `<nav id="site-navigation">
    <details data-menu><summary>我的</summary><div>
      <a href="/photos">图库</a><details data-menu><summary>嵌套</summary><a href="/nested">末项</a></details>
    </div></details>
    <details data-menu><summary>更多</summary><a href="/links">友链</a></details>
  </nav><button data-open-menu>菜单</button><button id="outside">外部</button>`,
    { url: "https://example.test/" },
  );
  t.after(() => window.close());
  const desktop = Object.assign(new EventTarget(), { matches: true });
  const hover = Object.assign(new EventTarget(), { matches: true });
  installGlobals(t, {
    document: window.document,
    location: window.location,
    Node: window.Node,
    Element: window.Element,
    matchMedia: (query) => (query.includes("min-width") ? desktop : hover),
  });
  const nav = initNavigation(() => {});
  const [parent, child, sibling] = window.document.querySelectorAll("details");
  const outside = window.document.getElementById("outside");
  const pointer = (element, type, pointerType = "mouse") =>
    element.dispatchEvent(Object.assign(new window.Event(type), { pointerType }));
  pointer(parent, "pointerenter", "touch");
  assert.equal(parent.open, false);
  pointer(parent, "pointerenter");
  assert.equal(parent.open, true);
  assert.equal(parent.querySelector("summary").getAttribute("aria-expanded"), "true");
  // 从伪元素间隙进入子面板时，部分浏览器仍向 details 派发 pointerleave。
  parent.dispatchEvent(
    Object.assign(new window.Event("pointerleave"), {
      pointerType: "mouse",
      relatedTarget: parent.querySelector("a"),
    }),
  );
  assert.equal(parent.open, true);
  pointer(child, "pointerenter");
  assert.equal(parent.open && child.open, true);
  pointer(sibling, "pointerenter");
  assert.equal(parent.open || child.open, false);
  assert.equal(sibling.open, true);
  pointer(sibling, "pointerleave");
  assert.equal(sibling.open, false);
  pointer(parent, "pointerenter");
  parent.querySelector("a").focus();
  pointer(parent, "pointerleave");
  assert.equal(parent.open, true);
  outside.focus();
  assert.equal(parent.open, false);
  parent.querySelector("summary").click();
  const escape = new window.KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true,
  });
  parent.addEventListener("keydown", nav.handleEscape);
  parent.querySelector("a").dispatchEvent(escape);
  assert.equal(parent.open, false);
  assert.equal(window.document.activeElement, parent.querySelector("summary"));
  desktop.matches = false;
  desktop.dispatchEvent(new Event("change"));
  pointer(parent, "pointerenter");
  assert.equal(parent.open, false);
  const mobileButton = window.document.querySelector("[data-open-menu]");
  mobileButton.click();
  const mine = parent.querySelector("summary");
  const more = sibling.querySelector("summary");
  mine.focus();
  mine.click();
  assert.equal(parent.open, true);
  mine.dispatchEvent(new window.FocusEvent("focusout", { bubbles: true }));
  assert.equal(parent.open, true, "轻触链接引发无目标移焦时，链接仍可接收 click");
  more.focus();
  assert.equal(parent.open, true, "从按下到激活前保留目标位置");
  more.click();
  assert.equal(parent.open, false);
  assert.equal(sibling.open, true);
  assert.equal(mobileButton.getAttribute("aria-expanded"), "true");
  mine.focus();
  mine.click();
  assert.equal(sibling.open, false);
  assert.equal(parent.open, true);
  assert.equal(mobileButton.getAttribute("aria-expanded"), "true");
  mine.click();
  assert.equal(parent.open, false);
});

await test("布局记录能供下一次加载恢复占位，保留其他历史字段及原生坐标控制", (t) => {
  const history = {
    state: { foreign: { keep: true } },
    scrollRestoration: "auto",
    replaceState(state) {
      this.state = state;
    },
  };
  const root = { scrollHeight: 2400, style: { getPropertyValue: () => "" } };
  let resize;
  const window = Object.assign(new EventTarget(), {
    scrollTo: () => assert.fail("记录尺寸不应移动页面"),
  });
  installGlobals(t, {
    history,
    window,
    innerWidth: 390,
    scrollY: 0,
    document: {
      documentElement: root,
      body: {},
      querySelector: (selector) =>
        selector === ".post-cover"
          ? { naturalWidth: 1200, naturalHeight: 800 }
          : { getBoundingClientRect: () => ({ height: 320 }), querySelector: () => null },
    },
    ResizeObserver: class {
      constructor(callback) {
        resize = callback;
      }
      observe() {}
    },
  });
  const geometry = initPageGeometry();
  const restore = () => renderHead({ type: "reload", width: 390, state: history.state });
  let page = restore();
  assert.equal(page.root.style.minHeight, "2400px");
  assert.equal(page.properties.get("--restored-comment-body-height"), "320px");
  assert.equal(page.properties.get("--restored-home-photos-height"), "320px");
  assert.equal(page.properties.get("--restored-cover-ratio"), 1.5);
  globalThis.scrollY = 401;
  geometry.updateScroll();
  page = restore();
  assert.equal(page.root.dataset.scrolled, "true");
  assert.equal(page.root.dataset.backTopVisible, "true");
  root.scrollHeight = 2600;
  resize();
  assert.equal(restore().root.style.minHeight, "2600px");
  root.scrollHeight = 2800;
  window.dispatchEvent(new Event("pagehide"));
  assert.equal(restore().root.style.minHeight, "2800px");
  assert.deepEqual(history.state.foreign, { keep: true });
  assert.equal(history.scrollRestoration, "auto");
  for (const state of ["foreign state", [1, 2]]) {
    history.state = state;
    resize();
    assert.equal(history.state, state);
  }
});

await test("评论恢复占位在公开宿主补齐高度或用户激活后释放，短分页不残留旧高度", async (t) => {
  const { JSDOM } = await import("jsdom");
  const { window } = new JSDOM(
    '<div class="comment-body"><div><comment-widget></comment-widget></div></div><button id="outside">外部</button>',
    { url: "https://example.test/message" },
  );
  t.after(() => window.close());
  const root = window.document.documentElement;
  const component = window.document.querySelector("comment-widget");
  const observations = new Map();
  let height = 0;
  component.getBoundingClientRect = () => ({ height });
  installGlobals(t, {
    document: window.document,
    window,
    history: window.history,
    innerWidth: 1024,
    scrollY: 1800,
    ResizeObserver: class {
      constructor(callback) {
        this.callback = callback;
      }
      observe(target) {
        this.target = target;
        observations.set(target, this.callback);
      }
      disconnect() {
        observations.delete(this.target);
      }
    },
  });
  const reserve = () => {
    root.style.setProperty("--restored-comment-body-height", "5406px");
    initPageGeometry();
  };
  reserve();
  observations.get(component)();
  height = 400;
  observations.get(component)();
  window.document.getElementById("outside").click();
  assert.equal(root.style.getPropertyValue("--restored-comment-body-height"), "5406px");
  height = 5406;
  observations.get(component)();
  assert.equal(root.style.getPropertyValue("--restored-comment-body-height"), "");
  assert.equal(observations.has(component), false);
  height = 1432;
  reserve();
  observations.get(component)();
  // Public composed click covers native mouse and keyboard button activation.
  component.dispatchEvent(new window.MouseEvent("click", { bubbles: true, composed: true }));
  assert.equal(root.style.getPropertyValue("--restored-comment-body-height"), "");
  assert.equal(observations.has(component), false);
});

await test("恢复占位只使用同宽度的历史尺寸，解析完成后释放且不隐藏正文", () => {
  const state = {
    mochiScroll: {
      width: 1024,
      height: 2400,
      commentBodyHeight: 320,
      homePhotosHeight: 663,
      coverRatio: 1.5,
    },
  };
  for (const [options, restores] of [
    [{ type: "reload" }, true],
    [{ type: "back_forward" }, true],
    [{ type: "navigate" }, false],
    [{ type: "reload", width: 390 }, false],
    [{ type: "reload", hash: "#chapter" }, false],
    [{ type: "reload", state: null }, false],
  ]) {
    const page = renderHead({ state, ...options });
    assert.equal(page.root.style.minHeight, restores ? "2400px" : undefined);
    assert.equal(
      page.properties.get("--restored-comment-body-height"),
      restores ? "320px" : undefined,
    );
    assert.equal(page.properties.get("--restored-cover-ratio"), restores ? 1.5 : undefined);
    assert.equal(page.root.dataset.homePhotosRestoring, restores ? "true" : undefined);
    assert.equal(
      page.properties.get("--restored-home-photos-height"),
      restores ? "663px" : undefined,
    );
    assert.equal(page.root.style.visibility, undefined);
    assert.equal(page.root.style.opacity, undefined);
    page.document.dispatchEvent(new Event("DOMContentLoaded"));
    assert.equal(page.root.style.minHeight, undefined);
    assert.equal(page.context.history.scrollRestoration, "auto");
  }
});

await test("首帧导航和回顶外观只继承刷新或历史返回的记录", () => {
  for (const [type, saved, expected] of [
    ["reload", true, true],
    ["reload", false, false],
    ["reload", undefined, false],
    ["back_forward", true, true],
    ["back_forward", false, false],
    ["back_forward", undefined, false],
    ["navigate", true, false],
  ]) {
    const state = saved === undefined ? null : { mochiScroll: { scrolled: saved, backTop: saved } };
    const { root } = renderHead({ type, state });
    assert.equal(root.dataset.scrolled, String(expected));
    assert.equal(root.dataset.backTopVisible, String(expected));
    // data-back-top 是按钮选择器；根节点不能因此被当作回顶按钮。
    assert.equal(root.dataset.backTop, undefined);
  }
});

await test("绘制前跟上原生恢复位置，之后按导航与回顶的各自阈值响应滚动", () => {
  const page = renderHead({ type: "reload" });
  page.paint(800);
  assert.equal(page.root.dataset.scrolled, "true");
  assert.equal(page.root.dataset.backTopVisible, "true");
  page.scrollTo(400);
  assert.equal(page.root.dataset.scrolled, "true");
  assert.equal(page.root.dataset.backTopVisible, "false");
  page.scrollTo(0);
  assert.equal(page.root.dataset.scrolled, "false");
  assert.equal(page.root.dataset.backTopVisible, "false");
});

await test("桌面账号菜单支持悬浮和触屏，内部焦点保留，跨入手机断点收起", async (t) => {
  const { JSDOM } = await import("jsdom");
  const { window } = new JSDOM(
    `<nav id="site-navigation"><details data-menu><summary>我的</summary><a href="/photos">图库</a></details></nav>
    <details class="account-menu" data-menu><summary>账号</summary><div><a href="/uc">个人中心</a><a href="/logout">退出</a></div></details>
    <button id="outside">外部</button>`,
    { url: "https://example.test/" },
  );
  t.after(() => window.close());
  const desktop = Object.assign(new EventTarget(), { matches: true });
  const hover = Object.assign(new EventTarget(), { matches: true });
  installGlobals(t, {
    document: window.document,
    location: window.location,
    Node: window.Node,
    Element: window.Element,
    matchMedia: (query) => (query.includes("min-width") ? desktop : hover),
  });
  const navigation = initNavigation(() => {});
  const menu = window.document.querySelector(".account-menu");
  const trigger = menu.querySelector("summary");
  const link = menu.querySelector("a");
  const outside = window.document.getElementById("outside");
  const pointer = (type, pointerType = "mouse", relatedTarget = null) =>
    menu.dispatchEvent(Object.assign(new window.Event(type), { pointerType, relatedTarget }));
  window.document.querySelector("#site-navigation summary").click();
  pointer("pointerenter");
  assert.equal(menu.open, true);
  assert.equal(window.document.querySelector("#site-navigation details").open, false);
  assert.equal(trigger.getAttribute("aria-expanded"), "true");
  pointer("pointerleave", "mouse", link);
  assert.equal(menu.open, true);
  pointer("pointerleave");
  assert.equal(menu.open, false);
  pointer("pointerenter");
  assert.equal(menu.open, true);
  link.focus();
  menu.querySelector('[href="/logout"]').focus();
  pointer("pointerleave");
  assert.equal(menu.open, true, "键盘焦点仍在面板内");
  outside.focus();
  assert.equal(menu.open, false);
  hover.matches = false;
  pointer("pointerenter");
  pointer("pointerenter", "touch");
  assert.equal(menu.open, false);
  trigger.click();
  assert.equal(menu.open, true);
  trigger.dispatchEvent(new window.FocusEvent("focusout", { bubbles: true }));
  assert.equal(menu.open, true, "触摸账号操作时保留菜单直到激活");
  menu.addEventListener("keydown", navigation.handleEscape);
  link.dispatchEvent(
    new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
  );
  assert.equal(menu.open, false);
  assert.equal(window.document.activeElement, trigger);
  trigger.click();
  navigation.closeOutsideMenus(outside);
  assert.equal(menu.open, false);
  assert.equal(trigger.getAttribute("aria-expanded"), "false");
  trigger.click();
  desktop.matches = false;
  desktop.dispatchEvent(new Event("change"));
  hover.matches = true;
  pointer("pointerenter");
  assert.equal(menu.open, false);
});

void test("按正文长度累计前台阅读时间，直接落在长文尾部不算读完", async () => {
  const { readingDelay, visibleReading } =
    await import("../../src/assets/js/control-center/reading-policy.js");
  assert.equal(readingDelay(" 记录 🌱 "), 2000);
  assert.equal(readingDelay("字".repeat(180)), 2000);
  assert.equal(readingDelay("字".repeat(181)), 3000);
  assert.equal(readingDelay("字".repeat(2500)), 10000);
  const sample = (top, bottom, seen = false) =>
    visibleReading({ top, bottom, height: bottom - top }, 800, 135, seen);
  assert.equal(sample(700, 3000), null);
  assert.equal(sample(-1600, 110), null);
  assert.equal(sample(-1600, 650), null);
  assert.deepEqual(sample(-1600, 650, true), { atEnd: true });
  assert.deepEqual(sample(5, 790), { atEnd: true });
  assert.deepEqual(sample(250, 950), { atEnd: false });
});

void test("同名的文章、瞬间和独立页按完整评论对象区分，并进入各自的讨论", async () => {
  const { subject, visibleComment, commentPath } =
    await import("../../src/assets/js/control-center/comment-source.js");
  for (const [kind, path, group, resource] of [
    ["post", "/archives/note", "content.halo.run", "Post"],
    ["moment", "/moments#note", "moment.halo.run", "Moment"],
    ["page", "/about", "content.halo.run", "SinglePage"],
  ]) {
    const row = { kind, path, id: "note" };
    const ref = subject(row);
    const item = {
      metadata: { name: "sample" },
      spec: {
        approved: true,
        subjectRef: { name: "note", group, kind: resource, version: "v1alpha1" },
      },
    };
    assert.equal(visibleComment(item, ref), true);
    const base = kind === "moment" ? "/moments?thread=note" : path;
    assert.equal(commentPath(row, "sample", true), base + "#comment-next-comment-sample");
    assert.equal(
      commentPath(row, "sample", false),
      base + (kind === "moment" ? "#comments-note" : "#comments"),
    );
    for (const key of ["kind", "group", "version", "name"]) {
      assert.equal(
        visibleComment(
          {
            ...item,
            spec: { ...item.spec, subjectRef: { ...item.spec.subjectRef, [key]: "other" } },
          },
          ref,
        ),
        false,
      );
    }
    assert.equal(visibleComment({ ...item, spec: { ...item.spec, approved: false } }, ref), false);
  }
});

void test("全站动态遵循站点评论开关，在禁评主页仍能读取其他公开讨论", async () => {
  const { siteDiscussionAvailable } =
    await import("../../src/assets/js/control-center/comment-source.js");
  const neverCheck = () => assert.fail("已有站点判据时不请求归档");
  assert.equal(
    await siteDiscussionAvailable({ comments: "false", commentNext: "true" }, neverCheck),
    false,
  );
  assert.equal(
    await siteDiscussionAvailable(
      { comments: "true", commentWidget: "false", commentNext: "true" },
      neverCheck,
    ),
    true,
  );
  assert.equal(
    await siteDiscussionAvailable({ comments: "true", commentWidget: "true" }, neverCheck),
    true,
  );
  for (const installed of [true, false])
    assert.equal(
      await siteDiscussionAvailable(
        { comments: "true", commentWidget: "false" },
        async () => installed,
      ),
      installed,
    );
});
