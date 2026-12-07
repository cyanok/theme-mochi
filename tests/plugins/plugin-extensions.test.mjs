import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import vm from "node:vm";

import { JSDOM } from "jsdom";

const source = stripTypeScriptTypes(
  await readFile(new URL("../../src/assets/js/paged-list.ts", import.meta.url), "utf8"),
)
  .replace(/^import .+;\r?\n/gm, "")
  .replaceAll("export function", "function");
const tick = () => new Promise(setImmediate);

function masonryFixture({ supported = true } = {}) {
  const dom = new JSDOM('<ol class="masonry-list"></ol>', { runScripts: "outside-only" });
  const { window } = dom;
  const list = window.document.querySelector("ol");
  const reads = [];
  const writes = [];
  const operations = [];
  const observed = new Map();
  let callback;
  let gap = 24;
  let disconnected = false;
  const frames = new Map();
  let nextFrame = 1;
  window.requestAnimationFrame = (fn) => {
    const id = nextFrame++;
    frames.set(id, fn);
    return id;
  };
  window.cancelAnimationFrame = (id) => frames.delete(id);
  window.getComputedStyle = () => ({ columnGap: `${gap}px` });
  window.ResizeObserver = supported
    ? class {
        constructor(fn) {
          callback = fn;
        }
        observe(card, options) {
          observed.set(card, options);
        }
        unobserve(card) {
          observed.delete(card);
        }
        disconnect() {
          disconnected = true;
          observed.clear();
        }
      }
    : undefined;
  const add = (height) => {
    const item = window.document.createElement("li");
    const card = window.document.createElement("article");
    card.getBoundingClientRect = () => {
      reads.push(card);
      operations.push("read");
      return { height };
    };
    Object.defineProperty(item.style, "gridRowEnd", {
      get: () => item.style.getPropertyValue("grid-row-end"),
      set: (value) => {
        writes.push(card);
        operations.push("write");
        item.style.setProperty("grid-row-end", value);
      },
    });
    item.append(card);
    list.append(item);
    return card;
  };
  const a = add(120.25);
  const b = add(200);
  const dispose = vm.runInContext(`${source}\ninitMasonry();`, dom.getInternalVMContext());
  return {
    dom,
    list,
    a,
    b,
    add,
    reads,
    writes,
    operations,
    observed,
    dispose,
    frames,
    flush: () => {
      for (const fn of frames.values()) fn();
    },
    get disconnected() {
      return disconnected;
    },
    span: (card) => card.parentElement.style.gridRowEnd,
    append: () => list.dispatchEvent(new window.Event("page-appended")),
    resize: (value) => {
      gap = value;
      window.dispatchEvent(new window.Event("resize"));
    },
    deliver: (...entries) =>
      callback(
        entries.map(([target, height]) => ({
          target,
          borderBoxSize: height === undefined ? [] : [{ blockSize: height }],
        })),
      ),
  };
}

void test("瀑布流先批量读取再写入，追加只测新卡片且立即分配空间", () => {
  const f = masonryFixture();
  assert.deepEqual(f.operations, ["read", "read", "write", "write"]);
  assert.equal(f.span(f.a), "span 145");
  assert.equal(f.span(f.b), "span 224");
  assert.equal(f.observed.get(f.a).box, "border-box");
  const c = f.add(75.5);
  f.append();
  assert.deepEqual(f.reads, [f.a, f.b, c]);
  assert.equal(f.span(c), "span 100", "焦点滚动前已完成新卡片布局");
  f.append();
  assert.equal(f.reads.length, 3);
  assert.equal(f.writes.length, 3);
  f.dispose();
  f.dom.window.close();
});

void test("高度增减使用观察器的边框尺寸，间距改变同步已有卡片且不重复测量", () => {
  const f = masonryFixture();
  f.deliver([f.a, 310.5], [f.b, 80]);
  assert.equal(f.writes.length, 2, "观察器回调不直接写布局");
  f.deliver([f.a, 311.5]);
  assert.equal(f.frames.size, 1, "连续通知合并到一帧，保留最新高度");
  f.flush();
  assert.equal(f.span(f.a), "span 336");
  assert.equal(f.span(f.b), "span 104");
  assert.equal(f.reads.length, 2);
  f.deliver([f.a, 311.5], [f.b, 80]);
  f.flush();
  assert.equal(f.writes.length, 4, "相同跨度不重复写样式");
  f.resize(30);
  f.flush();
  assert.equal(f.span(f.a), "span 342");
  assert.equal(f.span(f.b), "span 110");
  assert.equal(f.reads.length, 2);
  f.dispose();
  f.dom.window.close();
});

void test("移除便签会取消观察，销毁后追加和缩放不再修改布局", () => {
  const f = masonryFixture();
  f.a.parentElement.remove();
  f.append();
  assert.equal(f.observed.has(f.a), false);
  f.deliver([f.a, 500]);
  assert.equal(f.writes.length, 2);
  f.deliver([f.b, 400]);
  f.dispose();
  assert.equal(f.frames.size, 0, "销毁会取消待执行帧");
  assert.equal(f.disconnected, true);
  const c = f.add(100);
  f.append();
  f.resize(40);
  f.flush();
  assert.equal(f.span(c), "");
  assert.equal(f.writes.length, 2);
  f.dom.window.close();
});

void test("缺少观察器时保留CSS多列，缺少边框数据时仍批量测量", () => {
  const unsupported = masonryFixture({ supported: false });
  assert.equal(unsupported.list.classList.contains("is-masonry"), false);
  assert.equal(unsupported.reads.length, 0);
  unsupported.dom.window.close();
  const f = masonryFixture();
  f.operations.length = 0;
  f.deliver([f.a], [f.b]);
  f.flush();
  assert.deepEqual(f.operations, ["read", "read"]);
  f.dispose();
  f.dom.window.close();
});

const timeSource = stripTypeScriptTypes(
  await readFile(new URL("../../src/assets/js/moment-time.ts", import.meta.url), "utf8"),
).replaceAll("export function", "function");
const formatMomentTime = vm.runInNewContext(`${timeSource}\nformatMomentTime;`, { Intl, Date });

void test("瞬间相对时间按参考的秒、分钟、小时、天、月转换，满12个月显示日期", () => {
  const now = Date.parse("2026-11-07T12:00:00Z");
  for (const [seconds, expected] of [
    [59, "59 秒前"],
    [60, "1 分钟前"],
    [23 * 3600, "23 小时前"],
    [86400, "1 天前"],
    [5 * 86400, "5 天前"],
    [14 * 86400, "14 天前"],
    [30 * 86400, "1 个月前"],
    [360 * 86400, "2025/11/12"],
  ]) {
    assert.equal(
      formatMomentTime(new Date(now - seconds * 1000).toISOString(), now, "zh-CN", "刚刚"),
      expected,
    );
  }
  assert.equal(formatMomentTime(new Date(now).toISOString(), now, "zh-CN", "刚刚"), "刚刚");
  assert.equal(formatMomentTime("2026-11-07T12:01:00Z", now, "zh-CN", "刚刚"), "刚刚");
  assert.equal(formatMomentTime("2026-11-06T13:00:00Z", now, "en", "Just now"), "23 hours ago");
  assert.equal(formatMomentTime("invalid", now, "zh-CN", "刚刚"), null);
});

function card(name) {
  return {
    dataset: { entry: name },
    querySelectorAll: () => [],
    querySelector: () => null,
    focus() {},
    scrollIntoView() {},
  };
}
// A small DOM adapter keeps these tests focused on request/state behavior, not CSS or template strings.
function harness(
  fetchPage,
  { next = "/moments/page/2?tag=a%26b", type = "moments", auto = true } = {},
) {
  const button = Object.assign(new EventTarget(), {
    textContent: "more",
    hidden: !next,
    disabled: false,
  });
  const status = {
    textContent: "",
    dataset: {
      loading: "loading",
      error: "error",
      retry: "retry",
    },
    focus() {},
  };
  const items = Object.assign(new EventTarget(), {
    children: [card("a")],
    querySelectorAll() {
      return this.children;
    },
    append(...nodes) {
      this.children.push(...nodes);
    },
  });
  const more = { hidden: true };
  const navigation = { hidden: false };
  const root = {
    focus() {
      this.focused = true;
    },
    dataset: { pagedList: type },
    setAttribute(name, value) {
      this[name] = value;
    },
    removeAttribute(name) {
      delete this[name];
    },
    hasAttribute: () => auto,
    querySelector: (selector) =>
      ({
        ".load-more": more,
        ".plugin-page-navigation": navigation,
        "[data-page-items]": items,
        "[data-load-more]": button,
        "[data-cancel-restore]": new EventTarget(),
        "[data-page-status]": status,
        "[data-page-next]": next ? { href: `https://mochi.test${next}` } : null,
      })[selector],
  };
  let observer;
  const window = new EventTarget();
  const requests = [];
  const context = {
    browseProgress: () => ({ target: 1, save() {}, finish() {}, cancel() {}, dispose() {} }),
    document: { querySelector: () => root },
    window,
    location: new URL("https://mochi.test/moments?tag=a%26b"),
    URL,
    Event,
    DOMException,
    AbortController,
    IntersectionObserver: class {
      constructor(callback) {
        this.callback = callback;
        observer = this;
      }
      observe() {
        this.active = true;
      }
      disconnect() {
        this.active = false;
      }
    },
    DOMParser: class {
      parseFromString(text) {
        const data = JSON.parse(text);
        return {
          querySelector: () =>
            data.missing
              ? null
              : {
                  dataset: { pagedList: data.type ?? type },
                  querySelector: (selector) =>
                    selector === "[data-page-items]"
                      ? { children: data.names.map(card) }
                      : data.next
                        ? { getAttribute: () => data.next }
                        : null,
                },
        };
      }
    },
    fetch: async (url, options) => {
      requests.push({ url: String(url), signal: options.signal });
      const data = await fetchPage(requests.length, options.signal);
      return { ok: data.ok !== false, url: String(url), text: async () => JSON.stringify(data) };
    },
  };
  vm.runInNewContext(`${source}\ninitPagedList();`, context);
  return {
    button,
    root,
    more,
    navigation,
    status,
    items,
    requests,
    window,
    get observer() {
      return observer;
    },
    click: () => button.dispatchEvent(new Event("click")),
    near: () => observer.active && observer.callback([{ isIntersecting: true }]),
  };
}

void test("沿原生 nextUrl 保留筛选，并发点击及相交只读取一次；末页去重且停止请求", async () => {
  let release;
  const h = harness(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  h.click();
  h.click();
  h.near();
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].url, "https://mochi.test/moments/page/2?tag=a%26b");
  assert.equal(h.button.disabled, true);
  assert.equal(h.root["aria-busy"], "true");
  assert.equal(h.button.textContent, "loading");
  assert.equal(h.status.textContent, "", "加载反馈复用按钮，不插入独立行");
  release({ names: ["a", "b", "b", "c"] });
  await tick();
  assert.deepEqual(
    h.items.children.map((item) => item.dataset.entry),
    ["a", "b", "c"],
  );
  assert.equal(h.status.textContent, "", "新增卡片和按钮状态已经说明完成，不重复提示");
  assert.equal(h.root["aria-busy"], undefined);
  assert.equal(h.button.hidden, true);
  h.click();
  h.near();
  assert.equal(h.requests.length, 1);
});

void test("网络失败停止自动追加；显式重试沿同一地址恢复，不丢失已有卡片", async () => {
  const h = harness(async (call) => {
    if (call === 1) throw Error("offline");
    return { names: ["b"], next: "/moments/page/3?tag=a%26b" };
  });
  h.near();
  await tick();
  assert.equal(h.status.textContent, "error");
  assert.equal(h.button.textContent, "retry");
  assert.equal(h.root["aria-busy"], undefined);
  assert.equal(h.button.disabled, false);
  h.near();
  assert.equal(h.requests.length, 1);
  h.click();
  await tick();
  assert.equal(h.requests[1].url, h.requests[0].url);
  assert.deepEqual(
    h.items.children.map((item) => item.dataset.entry),
    ["a", "b"],
  );
  assert.equal(h.button.textContent, "more");
  assert.equal(h.status.textContent, "", "恢复后移除旧错误，不显示重复成功文字");
  assert.equal(h.observer.active, false, "重试成功后仍由用户决定继续加载");
});

void test("错误 HTTP 与错误页面不解释为末页，保留显式重试", async () => {
  for (const response of [{ ok: false }, { missing: true }, { type: "photos", names: [] }]) {
    const h = harness(async () => response);
    h.click();
    await tick();
    assert.equal(h.status.textContent, "error");
    assert.equal(h.button.hidden, false);
    assert.equal(h.items.children.length, 1);
  }
});

void test("重复页、循环 nextUrl 和跨源 nextUrl 不导致自动请求循环", async () => {
  const repeated = harness(async () => ({ names: ["a"], next: "/moments/page/3" }));
  repeated.near();
  await tick();
  repeated.near();
  assert.equal(repeated.requests.length, 1);
  assert.equal(repeated.button.hidden, false);
  const loop = harness(async () => ({ names: ["b"], next: "/moments/page/2?tag=a%26b" }));
  loop.click();
  await tick();
  loop.click();
  assert.equal(loop.requests.length, 1);
  assert.equal(loop.button.hidden, true);
  const duplicateEnd = harness(async () => ({ names: ["a"] }), { auto: false });
  duplicateEnd.click();
  await tick();
  assert.equal(duplicateEnd.root.focused, true, "无新增末页返回结果容器，不能聚焦空提示");
  assert.equal(duplicateEnd.status.textContent, "");
  const external = harness(async () => ({ names: ["b"], next: "https://external.test/page/3" }));
  external.click();
  await tick();
  external.click();
  await tick();
  assert.equal(external.requests.length, 1);
  assert.equal(external.status.textContent, "error");
});

void test("离开页面中止未完成的读取，保留原列表与手动加载能力", async () => {
  const h = harness(
    (_call, signal) =>
      new Promise((_resolve, reject) =>
        signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))),
      ),
  );
  h.click();
  h.window.dispatchEvent(new Event("pagehide"));
  await tick();
  assert.equal(h.requests[0].signal.aborted, true);
  assert.equal(h.items.children.length, 1);
  assert.equal(h.button.disabled, false);
  assert.equal(h.button.textContent, "retry");
});

void test("无下一页时不发请求", async () => {
  const h = harness(
    async () => {
      throw Error("must not request");
    },
    { next: "" },
  );
  h.click();
  assert.equal(h.requests.length, 0);
});

void test("手动加载只显示追加入口，不观察滚动，点击追加并保留筛选", async () => {
  const h = harness(async () => ({ names: ["b"], next: "/moments/page/3?tag=a%26b" }), {
    auto: false,
  });
  assert.equal(h.observer, undefined);
  assert.equal(h.requests.length, 0);
  assert.equal(h.more.hidden, false);
  assert.equal(h.navigation.hidden, true);
  h.click();
  h.click();
  await tick();
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].url, "https://mochi.test/moments/page/2?tag=a%26b");
  assert.deepEqual(
    h.items.children.map((item) => item.dataset.entry),
    ["a", "b"],
  );
  assert.equal(h.button.hidden, false);
  assert.equal(h.status.textContent, "", "追加成功不显示重复提示");
});

const messageSource = stripTypeScriptTypes(
  await readFile(new URL("../../src/assets/js/message-state.ts", import.meta.url), "utf8"),
)
  .replaceAll("export function", "function")
  .replaceAll("export class", "class");
const { MessageFeed, mergeMessages, isWallMessage } = vm.runInNewContext(
  `${messageSource}\n({ MessageFeed, mergeMessages, isWallMessage });`,
  { AbortController },
);

function message(name, spec = {}, owner = {}) {
  return {
    metadata: { name },
    spec: {
      approved: true,
      content: `<p>${name}</p>`,
      creationTime: "2026-11-07T00:00:00Z",
      ...spec,
    },
    owner: { displayName: name, role: "anonymous", ...owner },
  };
}

void test("留言墙仅收录公开访客主留言，讨论仍收录管理员的公开回复", () => {
  const visitor = message("visitor");
  const admin = message("admin", {}, { role: "admin" });
  const reply = message("reply", { commentName: "visitor" }, { role: "admin" });
  for (const entry of [
    admin,
    reply,
    message("pending", { approved: false }),
    message("private", { hidden: true }),
    { ...message("deleted"), metadata: { name: "deleted", deletionTimestamp: "2026-11-07" } },
  ])
    assert.equal(isWallMessage(entry), false);
  assert.equal(isWallMessage(visitor), true);
  const replies = mergeMessages([], { page: 1, hasNext: false, items: [reply] }, false);
  assert.equal(replies[0].metadata.name, "reply");
});

void test("留言合并独立置顶列表、更新重复记录，并移除已不公开的项目", () => {
  const pin = message("pin", { top: true, creationTime: "2025-01-01" });
  const old = message("old", { creationTime: "2026-01-01" });
  const fresh = message("new", { creationTime: "2026-11-07" });
  const result = mergeMessages(
    [old, fresh],
    {
      page: 2,
      hasNext: false,
      pinnedItems: [pin],
      items: [
        pin,
        message("old", { approved: false }),
        { ...fresh, status: { visibleReplyCount: 3 } },
      ],
    },
    true,
  );
  assert.deepEqual(
    Array.from(result, (entry) => entry.metadata.name),
    ["pin", "new"],
  );
  assert.equal(result[1].status.visibleReplyCount, 3);
});

void test("回复总数使用公开分页 total，支持审核后减少与零值，失败或迟到响应不覆盖已读总数", async () => {
  let total = 2;
  let fail = false;
  let release;
  let delayed = false;
  const feed = new MessageFeed(async (page) => {
    if (fail) throw Error("offline");
    if (delayed)
      return new Promise((resolve) => {
        release = resolve;
      });
    return {
      page,
      total,
      hasNext: total > 1,
      items: total ? [message("reply", { commentName: "root" })] : [],
    };
  }, false);
  await feed.load();
  assert.equal(feed.total, 2, "计数不能取一页的条目数");
  total = 0;
  await feed.refresh();
  assert.equal(feed.total, 0, "待审、私密回复不在公开 total 中，不能盲目加一");
  fail = true;
  await assert.rejects(feed.refresh(), /offline/);
  assert.equal(feed.total, 0);
  fail = false;
  delayed = true;
  const old = feed.refresh();
  feed.cancel();
  release({ page: 1, total: 99, hasNext: false, items: [] });
  assert.equal(await old, false);
  assert.equal(feed.total, 0);
});

void test("过滤后空页继续请求服务端后页，重复点击不并发读取", async () => {
  const pages = [];
  let release;
  const feed = new MessageFeed(async (page) => {
    pages.push(page);
    if (page === 1)
      return new Promise((resolve) => {
        release = resolve;
      });
    return { page, hasNext: false, items: [message("visitor")] };
  }, true);
  const loading = feed.load();
  assert.equal(await feed.load(), false);
  release({ page: 1, hasNext: true, items: [message("admin", {}, { role: "admin" })] });
  await loading;
  assert.deepEqual(pages, [1, 2]);
  assert.deepEqual(
    Array.from(feed.items, (entry) => entry.metadata.name),
    ["visitor"],
  );
  assert.equal(feed.hasNext, false);
});

void test("追加失败保留原留言并从失败页重试，不把重复置顶当作新页内容", async () => {
  const pages = [];
  let fail = true;
  const pin = message("pin", { top: true });
  const feed = new MessageFeed(async (page) => {
    pages.push(page);
    if (page === 1) return { page, hasNext: true, pinnedItems: [pin], items: [message("a")] };
    if (page === 2) return { page, hasNext: true, pinnedItems: [pin], items: [] };
    if (fail) throw Error("offline");
    return { page, hasNext: false, pinnedItems: [pin], items: [message("b")] };
  }, true);
  await feed.load();
  await assert.rejects(feed.load(), /offline/);
  assert.deepEqual(
    Array.from(feed.items, (entry) => entry.metadata.name),
    ["pin", "a"],
  );
  assert.equal(feed.nextPage, 3);
  assert.equal(feed.loading, false);
  fail = false;
  await feed.load();
  assert.deepEqual(pages, [1, 2, 3, 3]);
  assert.equal(feed.items.length, 3);
});

void test("提交后刷新保留已加载页范围，刷新失败不清空旧墙", async () => {
  let version = 0;
  const requests = [];
  const feed = new MessageFeed(async (page) => {
    requests.push(page);
    if (version === 1 && page === 2) throw Error("refresh failed");
    return { page, hasNext: page < 2, items: [message(`v${version}-${page}`)] };
  }, true);
  await feed.load();
  await feed.load();
  version = 1;
  await assert.rejects(feed.refresh(), /refresh failed/);
  assert.deepEqual(
    Array.from(feed.items, (entry) => entry.metadata.name),
    ["v0-1", "v0-2"],
  );
  version = 2;
  await feed.refresh();
  assert.deepEqual(
    Array.from(feed.items, (entry) => entry.metadata.name),
    ["v2-1", "v2-2"],
  );
  assert.deepEqual(requests, [1, 2, 1, 2, 1, 2]);
});

void test("取消旧讨论的迟到响应不覆盖状态，错误分页结构不推进游标", async () => {
  let release;
  const feed = new MessageFeed(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
    false,
  );
  const old = feed.load();
  feed.cancel();
  release({ page: 1, hasNext: false, items: [message("late")] });
  assert.equal(await old, false);
  assert.equal(feed.items.length, 0);
  const broken = new MessageFeed(async () => ({ page: 2, hasNext: false, items: [] }), true);
  await assert.rejects(broken.load(), /Unexpected comment page/);
  assert.equal(broken.nextPage, 1);
  assert.equal(broken.hasNext, true);
});
