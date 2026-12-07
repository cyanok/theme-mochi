import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import vm from "node:vm";

import { JSDOM } from "jsdom";

import { articleShareUrl, socialShareUrl } from "../../src/assets/js/share-links.ts";
import { wrapPosterText } from "../../src/assets/js/share-media.ts";
import { soundConfirmation } from "../../src/assets/js/sound.ts";
import { showToast } from "../../src/assets/js/toast.ts";
import { mountToasts } from "../helpers/toast-fixture.mjs";

const source = stripTypeScriptTypes(
  await readFile(new URL("../../src/assets/js/post-like.ts", import.meta.url), "utf8"),
)
  .replace(/^import .*;\n/gm, "")
  .replace("export function", "function");
function fixture({ stored = false, blocked = false, hideCount = false, fetch } = {}) {
  const dom = new JSDOM(
    `<div data-post-actions><button disabled data-post-like data-name="post-123" data-label="点赞" data-liked="已点赞" data-error="点赞失败" data-success="点赞成功" data-repeated="你已经点过赞了"><span data-post-like-count>8</span></button></div>`,
    { url: "https://mochi.test" },
  );
  const { document } = dom.window;
  document.querySelector("[data-post-like-count]").hidden = hideCount;
  const toast = mountToasts(dom.window);
  const storage = new Map(stored ? [["mochi.post-upvote.post-123", "1"]] : []);
  const context = vm.createContext({
    localStorage: {
      getItem: (key) => {
        if (blocked) throw Error("Blocked");
        return storage.get(key);
      },
      setItem: (key, value) => {
        if (blocked) throw Error("Blocked");
        storage.set(key, value);
      },
    },
    fetch,
    performance: dom.window.performance,
    createSoundPlayer: () => () => {},
    showToast,
    root: document.querySelector("div"),
  });
  vm.runInContext(source + ";initPostLike(root);", context);
  return {
    button: document.querySelector("button"),
    count: document.querySelector("[data-post-like-count]"),
    status: toast.message,
    toast,
    storage,
    close: () => dom.window.close(),
  };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));

void test("点赞请求使用原生 Post 引用，阻止并发点击，成功后才更新并记忆", async () => {
  let finish;
  const requests = [];
  const f = fixture({
    fetch: (...args) => {
      requests.push(args);
      return new Promise((resolve) => {
        finish = resolve;
      });
    },
  });
  f.button.focus();
  f.button.click();
  f.button.click();
  assert.equal(requests.length, 1);
  assert.equal(f.count.textContent, "8");
  assert.equal(f.button.getAttribute("aria-busy"), "true");
  assert.equal(requests[0][0], "/apis/api.halo.run/v1alpha1/trackers/upvote");
  assert.deepEqual(JSON.parse(requests[0][1].body), {
    group: "content.halo.run",
    plural: "posts",
    name: "post-123",
  });
  finish({ ok: true });
  await flush();
  assert.equal(f.count.textContent, "9");
  assert.equal(f.button.getAttribute("aria-pressed"), "true");
  f.toast.frame();
  assert.equal(f.status.textContent, "点赞成功");
  assert.equal(f.button.ownerDocument.activeElement, f.button);
  assert.equal(f.storage.get("mochi.post-upvote.post-123"), "1");
  f.button.click();
  f.toast.frame();
  assert.equal(requests.length, 1);
  assert.equal(f.count.textContent, "9");
  assert.equal(f.status.textContent, "你已经点过赞了");
  f.close();
});
void test("失败不增加计数且可以重试，存储禁用仍防止本页重复点赞", async () => {
  let attempt = 0;
  const f = fixture({ blocked: true, fetch: async () => ({ ok: ++attempt > 1 }) });
  f.button.click();
  await flush();
  assert.equal(f.count.textContent, "8");
  assert.equal(f.button.disabled, false);
  f.toast.frame();
  assert.equal(f.status.textContent, "点赞失败");
  f.button.click();
  await flush();
  f.button.click();
  f.toast.frame();
  assert.equal(f.count.textContent, "9");
  assert.equal(attempt, 2);
  assert.equal(f.status.textContent, "你已经点过赞了");
  f.close();
});
void test("刷新后的本机点赞状态仍可点击提示，但不再次发送", () => {
  const f = fixture({ stored: true, fetch: () => assert.fail("No duplicate request") });
  assert.equal(f.button.disabled, false);
  assert.equal(f.button.getAttribute("aria-pressed"), "true");
  f.button.click();
  f.toast.frame();
  assert.equal(f.status.textContent, "你已经点过赞了");
  assert.equal(f.count.textContent, "8");
  f.close();
});
void test("分享永久链接不包含目录锚点，保留查询与中文编码并拒绝脚本地址", () => {
  assert.equal(
    articleShareUrl("/archives/测试?preview=0#标题", "https://mochi.test/current"),
    "https://mochi.test/archives/%E6%B5%8B%E8%AF%95?preview=0",
  );
  assert.throws(() => articleShareUrl("javascript:alert(1)", "https://mochi.test"));
});
void test("各渠道正确编码标题、查询与链接，不把内容拼成额外参数", () => {
  const url = "https://mochi.test/文章?a=1&b=2";
  const title = "Hello & 你好 #标签";
  for (const channel of ["weibo", "x", "telegram", "facebook"]) {
    const link = new URL(socialShareUrl(channel, url, title));
    assert.equal(link.searchParams.get(channel === "facebook" ? "u" : "url"), url);
    if (channel !== "facebook")
      assert.equal(link.searchParams.get(channel === "weibo" ? "title" : "text"), title);
  }
  assert.equal(socialShareUrl("wechat", url, title), undefined);
});
void test("海报长中英文和 emoji 按宽度截断，不超行或拆开码点", () => {
  const context = { measureText: (text) => ({ width: Array.from(text).length * 10 }) };
  const lines = wrapPosterText(context, "分享😀文章 VeryLongWordThatWouldOverflow", 80, 3);
  assert.equal(lines.length, 3);
  assert.ok(lines.every((line) => context.measureText(line).width <= 80));
  assert.ok(lines[2].endsWith("…"));
  assert.ok(lines[0].includes("😀"));
  assert.deepEqual(wrapPosterText(context, "  ", 80, 3), []);
});

const dialogSource = stripTypeScriptTypes(
  await readFile(new URL("../../src/assets/js/article-share.ts", import.meta.url), "utf8"),
)
  .replace(/^import .*;\n/gm, "")
  .replace("export function", "function")
  .replace('import("./share-media")', "Promise.resolve(testRenderer)");
const dialogMarkup = await readFile(
  new URL("../../src/modules/article-share.html", import.meta.url),
  "utf8",
);
function dialogFixture(renderer = {}) {
  const dom = new JSDOM(
    `<div data-post-actions><button type="button" data-open-share>分享</button></div>${dialogMarkup}`,
    {
      url: "https://mochi.test/post#heading",
      runScripts: "outside-only",
    },
  );
  const { document, HTMLElement, Event } = dom.window;
  const dialog = document.querySelector("dialog");
  // This jsdom selector engine groups comma selectors by branch. Native browsers
  // return document order; model that order so the focus test matches runtime.
  const queryAll = dialog.querySelectorAll.bind(dialog);
  dialog.querySelectorAll = (selector) =>
    [...queryAll(selector)].sort((a, b) =>
      a.compareDocumentPosition(b) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
    );
  Object.assign(dialog.dataset, { url: "/post", title: "测试", copied: "已复制" });
  document.querySelector("[data-copy-label]").textContent = "本链";
  dialog.showModal = () => {
    dialog.open = true;
    dialog.tabIndex = -1;
    document.querySelector("[data-close-share]").focus();
  };
  dialog.close = () => {
    dialog.open = false;
    dialog.dispatchEvent(new Event("close"));
  };
  // jsdom has no layout; model the visibility filter while testing focus behavior.
  HTMLElement.prototype.getClientRects = function () {
    return this.closest("[hidden]") ? [] : [{}];
  };
  Object.assign(dom.window, {
    articleShareUrl,
    socialShareUrl,
    soundConfirmation,
    testRenderer: renderer,
  });
  let now = 0;
  let timerId = 0;
  const timers = new Map();
  dom.window.setTimeout = (callback, delay) => {
    timers.set(++timerId, { callback, at: now + delay });
    return timerId;
  };
  dom.window.clearTimeout = (id) => timers.delete(id);
  vm.runInContext(
    dialogSource +
      ';initArticleShare(document.querySelector("[data-post-actions]"), document.querySelector("dialog"));',
    dom.getInternalVMContext(),
  );
  return {
    dom,
    document,
    dialog,
    trigger: document.querySelector("[data-open-share]"),
    advance(ms) {
      now += ms;
      for (const [id, timer] of timers) {
        if (timer.at > now) continue;
        timers.delete(id);
        timer.callback();
      }
    },
  };
}
void test("分享弹窗首尾焦点循环、复制失败选中链接、关闭恢复入口与滚动", async () => {
  const f = dialogFixture();
  const close = f.document.querySelector("[data-close-share]");
  const copy = f.document.querySelector("[data-copy-share]");
  const lastChannel = f.document.querySelector('[data-share-channel="poster"]');
  f.trigger.click();
  assert.equal(f.document.activeElement, f.dialog);
  f.dialog.dispatchEvent(
    new f.dom.window.KeyboardEvent("keydown", {
      key: "Tab",
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    }),
  );
  assert.equal(f.document.activeElement, lastChannel);
  lastChannel.dispatchEvent(
    new f.dom.window.KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
  );
  assert.equal(f.document.activeElement, close);
  copy.click();
  await flush();
  const input = f.document.querySelector("[data-share-url]");
  assert.equal(input.value, "https://mochi.test/post");
  assert.equal(input.selectionEnd - input.selectionStart, input.value.length);
  assert.equal(f.document.querySelector("[data-copy-fallback]").hidden, false);
  assert.equal(f.document.activeElement, input);
  input.dispatchEvent(
    new f.dom.window.KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
  );
  assert.equal(f.document.activeElement, close);
  f.dialog.close();
  assert.equal(f.document.activeElement, f.trigger);
  assert.equal(f.document.documentElement.classList.contains("article-share-open"), false);
  f.dom.window.close();
});
void test("从快捷入口委托打开分享，关闭后返回该入口而不是文末按钮", () => {
  const f = dialogFixture();
  const origin = f.document.createElement("button");
  origin.textContent = "快捷操作来源";
  f.document.body.prepend(origin);
  origin.focus();
  f.trigger.click();
  assert.equal(f.dialog.open, true);
  f.dialog.close();
  assert.equal(f.document.activeElement, origin);
  f.dom.window.close();
});
void test("本链复制反馈两秒恢复，连续复制重新计时，关闭清理且不丢失焦点", async () => {
  const f = dialogFixture();
  const urls = [];
  Object.defineProperty(f.dom.window.navigator, "clipboard", {
    value: { writeText: async (url) => urls.push(url) },
  });
  const copy = f.document.querySelector("[data-copy-share]");
  assert.equal(f.document.querySelector(".share-channels").firstElementChild, copy);
  f.trigger.click();
  copy.focus();
  copy.click();
  await flush();
  assert.deepEqual(urls, ["https://mochi.test/post"]);
  assert.equal(copy.textContent.trim(), "已复制");
  assert.equal(f.document.querySelector("[data-copy-fallback]").hidden, true);
  assert.equal(f.document.querySelector("[data-share-status]").textContent, "");
  assert.equal(f.document.activeElement, copy);
  f.advance(1500);
  copy.click();
  await flush();
  f.advance(600);
  assert.equal(copy.textContent.trim(), "已复制", "旧计时器不能提前恢复新反馈");
  f.advance(1400);
  assert.equal(copy.textContent.trim(), "本链");
  copy.click();
  await flush();
  f.dialog.close();
  f.advance(2000);
  f.trigger.click();
  assert.equal(copy.textContent.trim(), "本链");
  assert.equal(copy.disabled, false);
  let finishCopy;
  f.dom.window.navigator.clipboard.writeText = () =>
    new Promise((resolve) => {
      finishCopy = resolve;
    });
  copy.click();
  f.dialog.close();
  f.trigger.click();
  finishCopy();
  await flush();
  assert.equal(copy.textContent.trim(), "本链", "关闭前的迟到结果不能污染重新打开的弹窗");
  assert.equal(copy.hasAttribute("aria-disabled"), false);
  f.dom.window.close();
});
void test("海报生成后在预览标题旁提供下载，切换二维码后移除下载地址", async () => {
  const f = dialogFixture({
    createPoster: async () => "data:image/png;base64,poster",
    createQr: async () => "data:image/png;base64,qr",
  });
  f.trigger.click();
  const download = f.document.querySelector("[data-download-poster]");
  f.document.querySelector('[data-share-channel="poster"]').click();
  await flush();
  assert.ok(download.closest(".share-detail-heading"));
  assert.equal(download.hidden, false);
  assert.equal(download.href, "data:image/png;base64,poster");
  assert.equal(download.download, "mochi-article.png");
  f.document.querySelector('[data-share-channel="wechat"]').click();
  await flush();
  assert.equal(download.hidden, true);
  assert.equal(download.hasAttribute("href"), false);
  f.dom.window.close();
});
void test("迟到的二维码生成不会重开已关闭的预览", async () => {
  let finish;
  const f = dialogFixture({
    createQr: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  f.trigger.click();
  f.document.querySelector('[data-share-channel="wechat"]').click();
  await flush();
  f.dialog.close();
  finish("data:image/png;base64,test");
  await flush();
  assert.equal(f.dialog.open, false);
  assert.equal(f.document.querySelector("[data-share-detail]").hidden, true);
  assert.equal(f.document.querySelector("[data-share-media]").hasAttribute("src"), false);
  f.dom.window.close();
});

void test("隐藏点赞数仍使用原生点赞行为，按钮可访问名称不泄露隐藏计数", async () => {
  let requests = 0;
  const f = fixture({
    hideCount: true,
    fetch: async () => {
      requests++;
      return { ok: true };
    },
  });
  assert.equal(f.button.getAttribute("aria-label").trim(), "点赞");
  f.button.click();
  await flush();
  assert.equal(requests, 1);
  assert.equal(f.count.hidden, true);
  assert.equal(f.count.textContent, "9");
  assert.equal(f.button.getAttribute("aria-label").trim(), "已点赞");
  assert.equal(f.button.getAttribute("aria-pressed"), "true");
  f.close();
});
