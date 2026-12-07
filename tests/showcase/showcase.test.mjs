import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import vm from "node:vm";

import { JSDOM } from "jsdom";

import {
  collectPostStatistics,
  createStatisticsLoader,
  fetchStatisticsPage,
  statisticsUrl,
  statisticsWindow,
  writingMonths,
} from "../../src/assets/js/post-statistics.ts";

async function homePhotoFixture(
  t,
  restoredHeight = 0,
  { previousPreview, navigation = "back_forward", navigationKey, layout, restoreOnSwap } = {},
) {
  const dom = new JSDOM(
    await readFile(new URL("../../src/modules/home-photos.html", import.meta.url), "utf8"),
    { url: "https://mochi.test/home", runScripts: "outside-only" },
  );
  t.after(() => dom.window.close());
  const w = dom.window;
  if (restoredHeight) {
    w.document.documentElement.dataset.homePhotosRestoring = "true";
    w.document.documentElement.style.setProperty(
      "--restored-home-photos-height",
      `${restoredHeight}px`,
    );
  }
  const root = w.document.querySelector("[data-home-photos]");
  root.dataset.photoTag = "主页精选 & 日常";
  root.dataset.untitled = "照片";
  if (navigationKey) {
    const entry = { key: navigationKey };
    Object.defineProperty(w, "navigation", {
      value: { currentEntry: entry, entries: () => [entry] },
    });
  }
  if (previousPreview) {
    if (navigationKey) {
      w.sessionStorage.setItem(
        "mochi.home-photos",
        JSON.stringify({ [navigationKey]: previousPreview }),
      );
    } else {
      w.history.replaceState({ anotherFeature: true, mochiHomePhotos: previousPreview }, "");
    }
  }
  if (layout) w.sessionStorage.setItem("mochi.home-photos-layout", JSON.stringify(layout));
  if (!restoreOnSwap) {
    w.performance.getEntriesByType = () => [{ type: navigation }];
    const bootstrap = root.querySelector("script");
    Object.defineProperty(w.document, "currentScript", { value: bootstrap });
    vm.runInContext(bootstrap.textContent, dom.getInternalVMContext());
  }
  const calls = [];
  w.fetch = (url, options) =>
    new Promise((resolve, reject) => calls.push({ url, options, resolve, reject }));
  const viewers = [];
  w.viewerModule = {
    createImageViewer: (slides, trigger, options) => {
      const viewer = {
        slides,
        trigger,
        options,
        init() {
          this.initialized = true;
        },
      };
      viewers.push(viewer);
      return viewer;
    },
    installImageThumbnails: (viewer) => {
      viewer.thumbnails = true;
    },
  };
  const source = stripTypeScriptTypes(
    await readFile(new URL("../../src/assets/js/home-photos.ts", import.meta.url), "utf8"),
  )
    .replaceAll("export ", "")
    .replace('import("./image-viewer")', "Promise.resolve(window.viewerModule)");
  vm.runInContext(
    `${source}\nconst photos = document.querySelector('[data-home-photos]');\n${restoreOnSwap ? `restoreHomePhotos(photos, ${navigation === "back_forward"});\n` : ""}initHomePhotos(photos);`,
    dom.getInternalVMContext(),
  );
  return {
    w,
    root,
    calls,
    viewers,
    async respond(index, items) {
      calls[index].resolve({ ok: true, json: async () => ({ items, hasNext: true }) });
      await new Promise(setImmediate);
    },
    cards: () => [...root.querySelectorAll(".home-photo")],
  };
}

const galleryPhoto = (id, overrides = {}) => ({
  spec: {
    url: `/original-${id}.jpg`,
    cover: `/cover-${id}.jpg`,
    displayName: `照片 ${id}`,
    description: "说明",
    ...overrides,
  },
});

void test("主页精选通过标签限量查询，文本安全渲染，预览和原图各用其地址", async (t) => {
  const f = await homePhotoFixture(t);
  assert.equal(f.root.querySelectorAll("[data-home-photo-list] > .home-photo-tile").length, 5);
  assert.equal(f.root.hasAttribute("data-photo-pending"), true);
  const query = f.calls[0].url;
  assert.equal(query.pathname, "/apis/api.photo.halo.run/v1alpha1/photos");
  assert.equal(query.searchParams.get("tag"), "主页精选 & 日常");
  assert.equal(query.searchParams.get("size"), "5");
  assert.equal(query.searchParams.get("page"), "1");
  await f.respond(
    0,
    Array.from({ length: 7 }, (_, i) =>
      galleryPhoto(i, { displayName: '<img src="x">', description: "<script>bad()</script>" }),
    ),
  );
  assert.equal(f.cards().length, 5);
  assert.equal(f.calls.length, 1, "不能因 hasNext 继续读取整库");
  assert.equal(f.root.hidden, false);
  assert.equal(f.root.hasAttribute("data-photo-pending"), false);
  assert.equal(f.cards()[0].href, "https://mochi.test/original-0.jpg");
  assert.equal(f.cards()[0].querySelector("img").src, "https://mochi.test/cover-0.jpg");
  assert.equal(f.cards()[0].querySelector(".home-photo-name").textContent, '<img src="x">');
  assert.equal(f.cards()[0].querySelector(".home-photo-caption img, script"), null);
  assert.equal(f.cards()[1].querySelector(".home-photo-description").hidden, true);
});

void test("空精选和失败不留下空章节，非图片协议不生成可执行入口", async (t) => {
  const empty = await homePhotoFixture(t);
  await empty.respond(0, []);
  assert.equal(empty.root.hidden, true);
  assert.equal(empty.root.hasAttribute("data-photo-pending"), false);
  const failed = await homePhotoFixture(t);
  failed.calls[0].resolve({ ok: false });
  await new Promise(setImmediate);
  assert.equal(failed.root.hidden, true);
  assert.equal(failed.root.hasAttribute("data-photo-pending"), false);
  const unsafe = await homePhotoFixture(t);
  await unsafe.respond(0, [
    galleryPhoto(1, { url: "javascript:alert(1)" }),
    galleryPhoto(2, { cover: "data:text/html,bad", displayName: "" }),
  ]);
  assert.equal(unsafe.cards().length, 1);
  assert.equal(unsafe.cards()[0].querySelector("img").src, unsafe.cards()[0].href);
  assert.equal(unsafe.cards()[0].querySelector(".home-photo-name").textContent, "照片 1");
});

void test("图库附件缩略尺寸在首次渲染、原生后退和 Swup 恢复时一致，原图地址保持不变", async (t) => {
  const fresh = await homePhotoFixture(t);
  await fresh.respond(0, [
    galleryPhoto(1, { url: "/upload/full.jpg", cover: "/upload/preview.jpg" }),
    galleryPhoto(2, { cover: "/upload/signed.jpg?signature=one" }),
    galleryPhoto(3, { cover: "https://images.test/preview.jpg" }),
  ]);
  const previousPreview = fresh.w.history.state.mochiHomePhotos;
  const native = await homePhotoFixture(t, 0, { previousPreview });
  const swapped = await homePhotoFixture(t, 0, { previousPreview, restoreOnSwap: true });
  for (const fixture of [fresh, native, swapped]) {
    const [local, signed, external] = fixture.cards();
    assert.match(local.querySelector("img").srcset, /\/upload\/preview\.jpg\?width=800 800w/);
    assert.equal(local.href, "https://mochi.test/upload/full.jpg");
    assert.equal(signed.querySelector("img").srcset, "");
    assert.equal(
      signed.querySelector("img").src,
      "https://mochi.test/upload/signed.jpg?signature=one",
    );
    assert.equal(external.querySelector("img").srcset, "");
  }
});

void test("历史照片占位保留到当前请求结束，成功、空结果、失败及改变宽度均释放", async (t) => {
  for (const outcome of ["success", "empty", "failure", "resize"]) {
    const f = await homePhotoFixture(t, 663);
    const page = f.w.document.documentElement;
    assert.equal(page.dataset.homePhotosRestoring, "true");
    assert.equal(page.style.getPropertyValue("--restored-home-photos-height"), "663px");
    assert.equal(f.root.hidden, true, "等待时不展示尚未载入的章节内容");
    if (outcome === "resize") f.w.dispatchEvent(new f.w.Event("resize"));
    else if (outcome === "failure") {
      f.calls[0].resolve({ ok: false });
      await new Promise(setImmediate);
    } else await f.respond(0, outcome === "success" ? [galleryPhoto(1)] : []);
    assert.equal(page.dataset.homePhotosRestoring, undefined);
    assert.equal(page.style.getPropertyValue("--restored-home-photos-height"), "");
    assert.equal(f.root.hidden, outcome !== "success");
  }
});

void test("离页取消精选请求，历史恢复重新载入，旧响应不隐藏新照片", async (t) => {
  for (const oldFirst of [true, false]) {
    const f = await homePhotoFixture(t, 663);
    f.w.dispatchEvent(new f.w.Event("pagehide"));
    assert.equal(f.calls[0].options.signal.aborted, true);
    f.w.dispatchEvent(new f.w.Event("pageshow"));
    if (oldFirst) {
      await f.respond(0, []);
      assert.equal(f.w.document.documentElement.dataset.homePhotosRestoring, "true");
    }
    await f.respond(1, [galleryPhoto(1)]);
    assert.equal(f.w.document.documentElement.dataset.homePhotosRestoring, undefined);
    if (!oldFirst) await f.respond(0, []);
    assert.equal(f.root.hidden, false);
    assert.equal(f.cards().length, 1);
    f.w.dispatchEvent(new f.w.Event("pageshow"));
    assert.equal(f.calls.length, 2, "已有结果不在历史恢复时重复加载");
  }
});

void test("原生后退重建时同步显示已知精选，刷新和标签变化时重新查询", async (t) => {
  const data = galleryPhoto(1, { displayName: "<strong>照片</strong>" });
  const preview = {
    tag: "主页精选 & 日常",
    photos: [
      {
        src: "https://mochi.test/original-1.jpg",
        thumbnail: "https://mochi.test/cover-1.jpg",
        title: data.spec.displayName,
        description: data.spec.description,
      },
    ],
  };
  const unchanged = await homePhotoFixture(t, 663, { previousPreview: preview });
  const [first] = unchanged.cards();
  assert.equal(unchanged.root.hidden, false);
  assert.equal(first.querySelector(".home-photo-name").textContent, data.spec.displayName);
  assert.equal(first.querySelector(".home-photo-name strong"), null);
  assert.equal(unchanged.calls.length, 0);
  assert.equal(unchanged.w.document.documentElement.dataset.homePhotosRestoring, undefined);
  first.click();
  await new Promise(setImmediate);
  assert.equal(unchanged.viewers[0].trigger, first);

  const refreshed = await homePhotoFixture(t, 663, {
    previousPreview: preview,
    navigation: "reload",
  });
  assert.equal(refreshed.root.hidden, true);
  await refreshed.respond(0, []);
  assert.equal(refreshed.root.hidden, true);
  assert.equal(refreshed.w.history.state.mochiHomePhotos.photos.length, 0);
  assert.equal(refreshed.w.history.state.anotherFeature, true);

  const otherTag = await homePhotoFixture(t, 663, {
    previousPreview: { ...preview, tag: "不同标签" },
  });
  assert.equal(otherTag.root.hidden, true);
  assert.equal(otherTag.cards().length, 0);
  await otherTag.respond(0, [data]);
  assert.deepEqual(structuredClone(otherTag.w.history.state.mochiHomePhotos), preview);

  const fresh = await homePhotoFixture(t, 0, { navigationKey: "home-entry" });
  fresh.w.sessionStorage.setItem("mochi.home-photos", '{"discarded-entry":{}}');
  await fresh.respond(0, [data]);
  const previews = JSON.parse(fresh.w.sessionStorage.getItem("mochi.home-photos"));
  assert.deepEqual(previews, { "home-entry": preview });
  const withoutState = await homePhotoFixture(t, 0, {
    previousPreview: previews["home-entry"],
    navigationKey: "home-entry",
  });
  assert.equal(withoutState.w.history.state, null);
  assert.equal(withoutState.root.hidden, false);
  assert.equal(withoutState.calls.length, 0);

  const softBack = await homePhotoFixture(t, 0, {
    previousPreview: preview,
    navigationKey: "home-entry",
    restoreOnSwap: true,
  });
  assert.equal(softBack.root.hidden, false);
  assert.equal(softBack.root.hasAttribute("data-photo-pending"), false);
  assert.equal(softBack.calls.length, 0);
  assert.equal(softBack.cards()[0].href, first.href);

  for (const restoreOnSwap of [false, true]) {
    const warm = await homePhotoFixture(t, 0, {
      navigation: "navigate",
      layout: JSON.parse(fresh.w.sessionStorage.getItem("mochi.home-photos-layout")),
      restoreOnSwap,
    });
    assert.equal(warm.root.querySelectorAll("[data-home-photo-list] > .home-photo-tile").length, 1);
    assert.equal(warm.cards().length, 0);
    assert.equal(warm.calls.length, 1, "新导航仍按标签重新读取数据");
  }
});

void test("主页大图只包含精选集合、打开所选项，不把封面尺寸当作原图尺寸", async (t) => {
  const f = await homePhotoFixture(t);
  await f.respond(0, [galleryPhoto(1), galleryPhoto(2, { cover: "" })]);
  const cards = f.cards();
  for (const card of cards) {
    Object.defineProperties(card.querySelector("img"), {
      naturalWidth: { value: 300 },
      naturalHeight: { value: 200 },
    });
  }
  cards[1].click();
  await new Promise(setImmediate);
  assert.equal(f.viewers.length, 1);
  const viewer = f.viewers[0];
  assert.equal(viewer.options.index, 1);
  assert.equal(viewer.trigger, cards[1]);
  assert.equal(viewer.slides.length, 2);
  assert.equal(viewer.slides[0].width, 0);
  assert.equal(viewer.slides[1].width, 300);
  assert.equal(viewer.initialized, true);
  assert.equal(viewer.thumbnails, true);
  assert.equal(f.calls.length, 1, "打开预览不能继续请求其他照片");
  const modified = new f.w.MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true });
  cards[0].dispatchEvent(modified);
  assert.equal(modified.defaultPrevented, false);
  assert.equal(f.viewers.length, 1);
});

function post(
  name,
  date,
  { visible = "PUBLIC", hidden = false, categories = [], names = [] } = {},
) {
  const [year, month, day] = date.split("-");
  return {
    metadata: {
      name,
      labels: {
        "content.halo.run/archive-year": year,
        "content.halo.run/archive-month": month,
        "content.halo.run/archive-day": day,
      },
    },
    spec: { visible, categories, title: name },
    status: { hideFromList: hidden, permalink: `/posts/${name}` },
    stats: { visit: 10 },
    categories: categories.map((id, index) => ({
      metadata: { name: id },
      spec: { displayName: names[index] ?? id },
    })),
  };
}

void test("统计查询保留两个过滤条件和稳定排序，不按默认置顶顺序分页", () => {
  const url = new URL(statisticsUrl(2), "https://mochi.invalid");
  assert.equal(url.pathname, "/apis/api.content.halo.run/v1alpha1/posts");
  assert.equal(url.searchParams.get("page"), "2");
  assert.equal(url.searchParams.get("size"), "100");
  assert.deepEqual(url.searchParams.getAll("fieldSelector"), [
    "spec.visible=PUBLIC",
    "status.hideFromList!=true",
  ]);
  assert.deepEqual(url.searchParams.getAll("sort"), ["spec.publishTime,asc", "metadata.name,asc"]);
});

void test("公历窗口包含起止日、闰日及补零的最近二十年，不依赖访客时区", () => {
  const leap = statisticsWindow("2024-02-29");
  assert.equal(leap.start, "2023-02-28");
  assert.equal(leap.days.size, 367);
  assert.equal(leap.days.get("2024-02-29"), 0);
  assert.equal(statisticsWindow("2025-03-01").days.size, 366);
  assert.equal(statisticsWindow("2025-02-28").days.size, 367);
  assert.deepEqual(
    [...leap.years.keys()],
    Array.from({ length: 20 }, (_, i) => 2005 + i),
  );
  assert.throws(() => statisticsWindow("2023-02-29"), /Invalid archive date/);
});

void test("顺序读取全部分页，同日累加、跨页去重、仅计主分类并排除非公开和隐藏文章", async () => {
  const calls = [];
  let active = 0;
  const result = await collectPostStatistics(
    "2026-01-01",
    new AbortController().signal,
    async (url) => {
      assert.equal(active++, 0, "分页不能并发");
      calls.push(url);
      await Promise.resolve();
      active -= 1;
      return calls.length === 1
        ? {
            hasNext: true,
            items: [
              post("a", "2025-12-31", {
                categories: ["child", "parent"],
                names: ["子分类", "父分类"],
              }),
              post("b", "2025-12-31", { categories: ["child"] }),
              post("private", "2025-12-31", { visible: "PRIVATE" }),
              post("password", "2025-12-31", { visible: "PASSWORD" }),
              post("hidden", "2025-12-31", { hidden: true }),
            ],
          }
        : {
            hasNext: false,
            items: [
              post("a", "2025-12-31"),
              post("new-year", "2026-01-01"),
              post("old", "2001-01-01"),
            ],
          };
    },
  );
  assert.equal(calls.length, 2);
  assert.equal(result.total, 4);
  assert.equal(result.visits, 40);
  assert.equal(result.writing.length, 3);
  assert.equal(new Set(result.writing.map((entry) => entry.date)).size, 2);
  assert.equal(result.days.get("2025-12-31"), 2);
  assert.equal(result.days.get("2026-01-01"), 1);
  assert.equal(result.years.get(2025), 2);
  assert.equal(result.years.get(2026), 1);
  assert.equal(result.years.has(2001), false);
  assert.equal(result.categories.has("parent"), false);
  assert.deepEqual(result.categories.get("child"), { name: "子分类", count: 2 });
  assert.equal(result.categories.get("").count, 2);
});

void test("空结果正常完成；第二页失败不返回局部数据，重新执行从第一页开始", async () => {
  const empty = await collectPostStatistics(
    "2026-01-01",
    new AbortController().signal,
    async () => ({ items: [], hasNext: false }),
  );
  assert.equal(empty.total, 0);
  assert.equal(empty.categories.size, 0);
  assert.ok([...empty.days.values(), ...empty.years.values()].every((count) => count === 0));
  let calls = 0;
  await assert.rejects(
    collectPostStatistics("2026-01-01", new AbortController().signal, async () => {
      calls += 1;
      if (calls === 2) throw new Error("Network failure");
      return { items: [post("a", "2026-01-01")], hasNext: true };
    }),
    /Network failure/,
  );
  const retry = await collectPostStatistics(
    "2026-01-01",
    new AbortController().signal,
    async (url) => {
      assert.equal(new URL(url, "https://mochi.invalid").searchParams.get("page"), "1");
      return { items: [post("a", "2026-01-01")], hasNext: false };
    },
  );
  assert.equal(retry.total, 1);
});

void test("离开页面取消读取；服务端归档日期缺失或非法时不猜测成功结果", async () => {
  const controller = new AbortController();
  let calls = 0;
  await assert.rejects(
    collectPostStatistics("2026-01-01", controller.signal, async () => {
      calls += 1;
      controller.abort();
      return { items: [], hasNext: true };
    }),
    { name: "AbortError" },
  );
  assert.equal(calls, 1);
  await assert.rejects(
    collectPostStatistics("2026-01-01", new AbortController().signal, async () => ({
      items: [post("missing", "")],
      hasNext: false,
    })),
    /Invalid archive date/,
  );
});

void test("错误 HTTP 或不完整分页响应不会当成零文章", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("unavailable", { status: 503 }));
  await assert.rejects(fetchStatisticsPage(statisticsUrl(1), new AbortController().signal), /503/);
  t.mock.method(globalThis, "fetch", async () => Response.json({ items: [] }));
  await assert.rejects(
    fetchStatisticsPage(statisticsUrl(1), new AbortController().signal),
    /Incomplete/,
  );
});

void test("导航认证在弹窗切换原生表单，仅收到原文登录态后刷新", async (t) => {
  const shell = await readFile(new URL("../../src/modules/shell.html", import.meta.url), "utf8");
  const fragments = JSDOM.fragment(shell);
  // Thymeleaf's `shell :: header` also matches literal header elements.
  assert.deepEqual(
    [...fragments.querySelectorAll("header")],
    [fragments.querySelector(".site-header")],
  );
  const template = fragments.querySelector(".login-dialog");
  const dom = new JSDOM(
    '<a data-auth-entry href="/login">登录</a>' +
      '<details><summary>账号</summary><a data-auth-entry href="/logout">退出</a></details>' +
      '<header class="site-header"><button data-open-menu>菜单</button></header>' +
      template.outerHTML,
    { url: "https://mochi.test/archives/post?tag=a%26b#comments", runScripts: "outside-only" },
  );
  t.after(() => dom.window.close());
  const w = dom.window;
  const theme = w.document.documentElement.style;
  theme.colorScheme = "dark";
  theme.setProperty("--color-accent-focus", "#8fdab3");
  const dialog = w.document.querySelector("dialog");
  dialog.dataset.loginUrl = "/login";
  dialog.dataset.loginLabel = "登录";
  dialog.dataset.loginIntro = "欢迎回来，登录后继续。";
  dialog.dataset.signupIntro = "你将在此创建一个新账号。";
  dialog.dataset.resetIntro = "输入注册邮箱，我们会发送重置链接。";
  assert.ok(dialog.hasAttribute("autofocus"));
  assert.equal(dialog.querySelector("[autofocus]"), null);
  const link = w.document.querySelector("[data-auth-entry]");
  link.getClientRects = () => [new w.DOMRect(0, 0, 40, 40)];
  const source = await readFile(
    new URL("../../src/assets/js/login-dialog.ts", import.meta.url),
    "utf8",
  );
  let refreshes = 0;
  let fallback;
  const location = new URL(w.location.href);
  location.reload = () => refreshes++;
  location.assign = (url) => {
    fallback = url;
  };
  const init = vm.runInNewContext(
    stripTypeScriptTypes(source.replace("export function", "function")) + "\ninitLoginDialog",
    {
      window: w,
      document: w.document,
      location,
      URL,
      ResizeObserver: class {
        observe() {}
        disconnect() {}
      },
    },
  );
  let menusClosed = 0;
  const menu = w.document.querySelector("details");
  const closeMenus = () => {
    menusClosed++;
    menu.open = false;
  };
  dialog.showModal = undefined;
  init(closeMenus, "/auth.css");
  assert.equal(link.hasAttribute("aria-haspopup"), false);
  assert.equal(link.pathname, "/login");
  dialog.showModal = () => {
    dialog.open = true;
    // Model native dialog focusability and Chromium's initial focus on the first button.
    dialog.tabIndex = -1;
    dialog.querySelector(".auth-close").focus();
  };
  init(closeMenus, "/auth.css");
  const click = (options = {}) => {
    const event = new w.MouseEvent("click", { cancelable: true, ...options });
    link.dispatchEvent(event);
    return event.defaultPrevented;
  };
  assert.equal(click({ ctrlKey: true }), false);
  assert.equal(dialog.querySelector("iframe"), null);
  assert.equal(click(), true);
  const firstFrame = dialog.querySelector("iframe");
  assert.equal(dialog.open, true);
  assert.equal(w.document.activeElement, dialog);
  assert.equal(menusClosed, 1);
  assert.equal(
    new URL(firstFrame.src).searchParams.get("redirect_uri"),
    "/archives/post?tag=a%26b#comments",
  );
  assert.equal(dialog.querySelector("a"), null);
  const login = new JSDOM(
    '<main class="gateway-wrapper"><h1 class="form-title">登录</h1><a href="/signup">注册</a></main>',
    { url: firstFrame.src },
  );
  t.after(() => login.window.close());
  Object.defineProperty(firstFrame, "contentDocument", { value: login.window.document });
  firstFrame.dispatchEvent(new w.Event("load"));
  assert.equal(dialog.classList.contains("has-page"), false);
  login.window.document.querySelector("link").dispatchEvent(new w.Event("load"));
  const loginForm = login.window.document.querySelector(".gateway-wrapper");
  assert.equal(login.window.document.documentElement.style.colorScheme, "dark");
  assert.equal(loginForm.style.getPropertyValue("--color-accent-focus"), "#8fdab3");
  login.window.document.querySelector("a").click();
  const frame = dialog.querySelector("iframe[data-pending]");
  assert.equal(new URL(frame.src).pathname, "/signup");
  assert.equal(firstFrame.isConnected, true);
  assert.equal(firstFrame.inert, true);
  const returned = new JSDOM(
    '<main class="gateway-wrapper"><h1 class="form-title">注册</h1>' +
      '<a href="/login?method=email-code">登录</a><a href="/password-reset/email">找回密码</a>' +
      '<form method="post" action="/signup"></form></main>',
    { url: location.origin + "/signup" },
  );
  t.after(() => returned.window.close());
  Object.defineProperty(frame, "contentDocument", { value: returned.window.document });
  const page = returned.window.document;
  const formArea = dialog.querySelector(".auth-body");
  page.querySelector(".gateway-wrapper").getBoundingClientRect = () => ({ height: 625.2 });
  frame.dispatchEvent(new w.Event("load"));
  assert.equal(dialog.querySelector("h2").textContent, "登录");
  assert.equal(dialog.querySelector(".auth-intro").textContent, dialog.dataset.loginIntro);
  assert.equal(formArea.classList.contains("is-ready"), true);
  assert.equal(formArea.getAttribute("aria-busy"), "true");
  theme.colorScheme = "light";
  theme.setProperty("--color-accent-focus", "#305b47");
  await Promise.resolve(); // The outgoing form is still visible while the new stylesheet loads.
  assert.equal(loginForm.style.getPropertyValue("--color-accent-focus"), "#305b47");
  page.querySelector('link[rel="stylesheet"]').dispatchEvent(new w.Event("load"));
  assert.equal(page.documentElement.style.colorScheme, "light");
  assert.equal(
    page.querySelector(".gateway-wrapper").style.getPropertyValue("--color-accent-focus"),
    "#305b47",
  );
  assert.equal(dialog.querySelector("h2").textContent, "注册");
  assert.equal(dialog.querySelector(".auth-intro").textContent, dialog.dataset.signupIntro);
  assert.equal(firstFrame.isConnected, false);
  assert.equal(frame.inert, false);
  assert.equal(dialog.classList.contains("has-page"), true);
  assert.equal(formArea.style.getPropertyValue("--auth-height"), "626px");
  assert.equal(formArea.getAttribute("aria-busy"), "false");
  const nextLogin = new URL(page.querySelector("a").href);
  assert.equal(nextLogin.searchParams.get("method"), "email-code");
  assert.equal(nextLogin.searchParams.get("redirect_uri"), "/archives/post?tag=a%26b#comments");
  assert.equal(page.querySelector("a:nth-of-type(2)").target, "");
  assert.equal(page.querySelector("form").target, "");
  assert.equal(page.querySelector("form").method, "post");
  returned.window.dispatchEvent(new returned.window.Event("pagehide"));
  assert.equal(formArea.classList.contains("is-ready"), false);
  assert.equal(formArea.getAttribute("aria-busy"), "true");
  returned.reconfigure({ url: location.origin + "/password-reset/email" });
  page.querySelector("form").innerHTML = '<input type="email">';
  frame.dispatchEvent(new w.Event("load"));
  page.querySelector('link[rel="stylesheet"]:last-of-type').dispatchEvent(new w.Event("load"));
  assert.equal(dialog.querySelector(".auth-intro").textContent, dialog.dataset.resetIntro);
  frame.dispatchEvent(new w.Event("load"));
  page.querySelector('link[rel="stylesheet"]:last-of-type').dispatchEvent(new w.Event("error"));
  assert.equal(fallback, returned.window.location.href);
  assert.equal(formArea.classList.contains("is-ready"), false);
  const notify = (source, origin) =>
    w.dispatchEvent(new w.MessageEvent("message", { source, origin, data: "mochi:auth-return" }));
  returned.reconfigure({ url: location.href });
  notify(frame.contentWindow, location.origin);
  assert.equal(refreshes, 0);
  page.body.innerHTML =
    '<header class="site-header"><div class="account-menu"><img data-account-avatar></div></header>';
  notify(w, location.origin);
  notify(frame.contentWindow, "https://other.test");
  returned.reconfigure({ url: location.origin + "/challenges/two-factor/totp" });
  notify(frame.contentWindow, location.origin);
  assert.equal(refreshes, 0);
  returned.reconfigure({ url: location.href });
  notify(frame.contentWindow, location.origin);
  assert.equal(refreshes, 1);
  dialog.open = false;
  dialog.dispatchEvent(new w.Event("close"));
  assert.equal(dialog.querySelector("iframe"), null);
  assert.equal(w.document.activeElement, link);
  const summary = menu.querySelector("summary");
  summary.getClientRects = () => [new w.DOMRect(0, 0, 40, 40)];
  menu.open = true;
  menu.querySelector("a").click();
  assert.equal(dialog.open, true);
  assert.equal(menusClosed, 2);
  assert.equal(menu.open, false);
  dialog.open = false;
  dialog.dispatchEvent(new w.Event("close"));
  assert.equal(w.document.activeElement, summary);
  link.click();
  link.getClientRects = () => [];
  dialog.open = false;
  dialog.dispatchEvent(new w.Event("close"));
  assert.equal(w.document.activeElement, w.document.querySelector("[data-open-menu]"));
});

void test("共享入口不加载展示用三维模型", async () => {
  const common = await readFile(new URL("../../src/assets/js/main.ts", import.meta.url), "utf8");
  assert.doesNotMatch(common, /import\(.*(?:model|three)|from ["']three/);
});

void test("写作卡片覆盖十二个日历月，月底与闰日不遗漏，排除图外和未来文章", async () => {
  const months = writingMonths("2024-02-29");
  assert.equal(months.length, 12);
  assert.equal(months[0].month, "2023-03");
  assert.deepEqual(months.at(-1).blocks.at(-1), { start: "2024-02-22", end: "2024-02-29" });
  assert.equal(months[0].blocks.at(-1).end, "2023-03-31");
  const data = await collectPostStatistics(
    "2024-02-29",
    new AbortController().signal,
    async () => ({
      hasNext: false,
      items: [
        post("before", "2023-02-28"),
        post("first", "2023-03-01"),
        post("leap", "2024-02-29"),
        post("future", "2024-03-01"),
      ],
    }),
  );
  assert.deepEqual(
    data.writing.map((entry) => entry.title),
    ["first", "leap"],
  );
  assert.equal(data.total, 4);
});

void test("写作卡片复用在途请求和成功结果，失败后允许从头重试", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls += 1;
    if (calls === 1) return new Response("unavailable", { status: 503 });
    return Response.json({ items: [post("one", "2026-11-01")], hasNext: false });
  });
  const loader = createStatisticsLoader("2026-11-15");
  const first = loader.load();
  assert.equal(loader.load(), first);
  await assert.rejects(first, /503/);
  const data = await loader.load();
  assert.equal(await loader.load(), data);
  assert.equal(calls, 2);
});

const cardSource = stripTypeScriptTypes(
  await readFile(new URL("../../src/assets/js/writing-card.ts", import.meta.url), "utf8"),
)
  .replace(/^import .*?from .*?;\n/s, "")
  .replaceAll("export function", "function");
const cardMarkup = await readFile(
  new URL("../../src/modules/home-writing.html", import.meta.url),
  "utf8",
);
const tick = () => new Promise(setImmediate);

const projectsSource = stripTypeScriptTypes(
  await readFile(new URL("../../src/assets/js/home-projects.ts", import.meta.url), "utf8"),
).replace("export function", "function");

function projectsFixture() {
  const dom = new JSDOM(
    `<section class="home-projects"><div class="home-project-controls" hidden>
      <button data-project-previous></button><button data-project-next></button>
    </div><div class="home-projects-grid">${"<article class='home-project-card'><a href='/mochi'>Mochi</a></article>".repeat(4)}</div></section>`,
    { runScripts: "outside-only" },
  );
  const { window } = dom;
  const list = window.document.querySelector(".home-projects-grid");
  const controls = window.document.querySelector(".home-project-controls");
  const previous = controls.querySelector("[data-project-previous]");
  const next = controls.querySelector("[data-project-next]");
  let width = 940;
  let contentWidth = 1260;
  let resize;
  let observed = false;
  const media = { matches: false };
  const calls = [];
  Object.defineProperties(list, {
    clientWidth: { get: () => width },
    scrollWidth: { get: () => contentWidth },
  });
  [...list.children].forEach((card, i) =>
    Object.defineProperty(card, "offsetLeft", { value: i * 320 }),
  );
  list.scrollBy = (options) => {
    calls.push(options);
    list.scrollLeft = Math.max(0, Math.min(contentWidth - width, list.scrollLeft + options.left));
    list.dispatchEvent(new window.Event("scroll"));
  };
  window.matchMedia = () => media;
  window.ResizeObserver = class {
    constructor(callback) {
      resize = callback;
    }
    observe() {
      observed = true;
    }
    disconnect() {
      observed = false;
    }
  };
  vm.runInContext(
    `${projectsSource}\ninitHomeProjects(document.querySelector('section'));`,
    dom.getInternalVMContext(),
  );
  return {
    dom,
    window,
    list,
    controls,
    previous,
    next,
    calls,
    media,
    resize(viewport, content) {
      width = viewport;
      contentWidth = content;
      resize();
    },
    isObserved: () => observed,
  };
}

void test("作品前后按钮只在溢出时显示，滚动到边界后禁用且不循环", () => {
  const f = projectsFixture();
  assert.equal(f.controls.hidden, false);
  assert.equal(f.previous.disabled, true);
  f.next.click();
  assert.equal(f.list.scrollLeft, 320);
  assert.equal(f.next.disabled, true);
  assert.equal(f.previous.disabled, false);
  f.next.click();
  assert.equal(f.calls.length, 1);
  f.previous.click();
  assert.equal(f.list.scrollLeft, 0);
  f.resize(1260, 1260);
  assert.equal(f.controls.hidden, true);
  f.resize(620, 1260);
  assert.equal(f.controls.hidden, false);
  assert.equal(f.next.disabled, false);
  f.dom.window.close();
});

void test("作品滑动每次前进一张，系统或主题减少动效时直接定位", () => {
  const f = projectsFixture();
  f.next.click();
  assert.equal(f.calls[0].left, 320);
  assert.equal(f.calls[0].behavior, "smooth");
  f.media.matches = true;
  f.previous.click();
  assert.equal(f.calls[1].behavior, "instant");
  f.media.matches = false;
  f.window.document.documentElement.dataset.motion = "reduced";
  f.next.click();
  assert.equal(f.calls[2].behavior, "instant");
  f.dom.window.close();
});

void test("作品页面离开停止尺寸监听，历史返回恢复按钮状态", () => {
  const f = projectsFixture();
  f.window.dispatchEvent(new f.window.Event("pagehide"));
  assert.equal(f.isObserved(), false);
  f.list.scrollLeft = 320;
  f.window.dispatchEvent(new f.window.Event("pageshow"));
  assert.equal(f.isObserved(), true);
  assert.equal(f.next.disabled, true);
  f.dom.window.close();
});

async function writingFixture({ fail = false, empty = false, interrupted = false } = {}) {
  const dom = new JSDOM(
    `<html lang="zh-CN"><body><button id="outside">外部</button>${cardMarkup}</body></html>`,
    { url: "https://mochi.test/home", runScripts: "outside-only" },
  );
  const { window } = dom;
  // Native top-layer stacking and hit testing are verified on the Halo page.
  window.HTMLElement.prototype.showPopover = function () {
    this.dataset.testOpen = "true";
  };
  window.HTMLElement.prototype.hidePopover = function () {
    delete this.dataset.testOpen;
  };
  window.HTMLElement.prototype.getBoundingClientRect = function () {
    return this.classList.contains("writing-cell")
      ? { left: 100, top: 100, bottom: 124, width: 24, height: 24 }
      : { left: 20, top: 132, bottom: 516, width: 352, height: 384 };
  };
  const root = window.document.querySelector("[data-writing-card]");
  Object.assign(root.dataset, {
    today: "2026-11-15",
    count: "发布 %count% 篇",
    summary: "共 %count% 篇",
    empty: "没有发布",
    loading: "加载",
    error: "失败",
  });
  let now = 0;
  let id = 0;
  const timers = new Map();
  window.setTimeout = (fn, ms) => {
    timers.set(++id, { fn, at: now + ms });
    return id;
  };
  window.clearTimeout = (timer) => timers.delete(timer);
  let calls = 0;
  let interrupt;
  const data = await collectPostStatistics(
    "2026-11-15",
    new AbortController().signal,
    async () => ({
      items: empty
        ? []
        : [
            post("<img src=x onerror=alert(1)>", "2026-08-15"),
            post("second", "2026-08-16"),
            post("third", "2026-08-16"),
          ],
      hasNext: false,
    }),
  );
  const context = dom.getInternalVMContext();
  Object.assign(context, {
    writingMonths,
    calendarDate: (value) => new Date(`${value}T00:00:00Z`),
    loadStatistics: async () => {
      calls++;
      if (interrupted && calls === 1)
        await new Promise((_, reject) => {
          interrupt = () =>
            reject(Object.assign(new window.Error("aborted"), { name: "AbortError" }));
        });
      if (fail && calls === 1) throw new Error("failed");
      return data;
    },
  });
  vm.runInContext(
    `${cardSource}\ninitWritingCard(document.querySelector('[data-writing-card]'), loadStatistics);`,
    context,
  );
  await tick();
  const button = [...root.querySelectorAll("button.writing-cell")].find((cell) =>
    cell.getAttribute("aria-label").startsWith("2026-08-15"),
  );
  const panel = root.querySelector(".writing-popover");
  return {
    dom,
    window,
    root,
    button,
    panel,
    interrupt: () => interrupt(),
    calls: () => calls,
    advance(ms) {
      now += ms;
      for (const [key, timer] of timers)
        if (timer.at <= now) {
          timers.delete(key);
          timer.fn();
        }
    },
    pointer(element, type, pointerType = "mouse") {
      const event = new window.Event(type);
      Object.defineProperty(event, "pointerType", { value: pointerType });
      element.dispatchEvent(event);
    },
  };
}

void test("短悬停显示摘要，700ms后展示可点击标题，移入列表保持打开且不解析标题HTML", async (t) => {
  const f = await writingFixture();
  t.after(() => f.dom.window.close());
  f.pointer(f.button, "pointerenter");
  assert.equal(f.root.querySelector(".writing-tooltip").hidden, false);
  f.advance(699);
  assert.equal(f.panel.hidden, true);
  f.advance(1);
  assert.equal(f.panel.hidden, false);
  assert.equal(f.panel.querySelectorAll("a[href]").length, 3);
  assert.equal(f.panel.querySelector("img"), null);
  assert.match(f.panel.querySelector("a").textContent, /<img/);
  f.pointer(f.button, "pointerleave");
  const bridge = f.root.querySelector(".writing-bridge");
  assert.equal(bridge.hidden, false);
  f.pointer(bridge, "pointerenter");
  f.advance(500);
  assert.equal(f.panel.hidden, false, "在方块与面板的通路停留不应关闭");
  f.pointer(bridge, "pointerleave");
  f.pointer(f.panel, "pointerenter");
  f.advance(200);
  assert.equal(f.panel.hidden, false);
  f.pointer(f.panel, "pointerleave");
  f.advance(160);
  assert.equal(f.panel.hidden, true);
  f.pointer(f.button, "pointerenter");
  f.advance(100);
  f.pointer(f.button, "pointerleave");
  f.advance(900);
  assert.equal(f.panel.hidden, true, "快速扫过不能延迟弹出旧方块");
});

void test("日历详情支持点按和键盘，实际滚动或外部点击关闭，关闭按钮回焦", async (t) => {
  const f = await writingFixture();
  t.after(() => f.dom.window.close());
  f.pointer(f.button, "pointerenter", "touch");
  f.advance(1000);
  assert.equal(f.panel.hidden, true);
  f.button.click();
  assert.equal(f.panel.hidden, false);
  assert.equal(f.button.getAttribute("aria-expanded"), "true");
  assert.equal(f.window.document.activeElement, f.panel.querySelector("button"));
  f.panel.dispatchEvent(new f.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(f.panel.hidden, true);
  assert.equal(f.window.document.activeElement, f.button);
  f.button.dispatchEvent(
    new f.window.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
  );
  assert.match(f.window.document.activeElement.getAttribute("aria-label"), /^2026-08-22/);
  f.button.click();
  f.panel.querySelector("button").click();
  assert.equal(f.window.document.activeElement, f.button);
  f.button.click();
  f.window.document.dispatchEvent(new f.window.Event("scroll"));
  assert.equal(f.panel.hidden, false, "历史恢复的迟到事件没有改变当前位置");
  f.window.scrollY = 80;
  f.window.document.dispatchEvent(new f.window.Event("scroll"));
  assert.equal(f.panel.hidden, true);
  f.button.click();
  f.pointer(f.window.document.querySelector("#outside"), "pointerdown");
  f.window.document.dispatchEvent(new f.window.Event("pointerdown"));
  assert.equal(f.panel.hidden, true);
  assert.equal(f.root.querySelector("[data-writing-days]").textContent, "2");
});

void test("零文章保留空网格和真实零值，失败不冒充零结果且可手动重试", async (t) => {
  const empty = await writingFixture({ empty: true });
  t.after(() => empty.dom.window.close());
  assert.equal(empty.root.querySelectorAll(".writing-cell").length, 48);
  assert.equal(empty.root.querySelector("[data-writing-total]").textContent, "0");
  empty.button.click();
  assert.match(empty.panel.textContent, /没有发布/);
  const failed = await writingFixture({ fail: true });
  t.after(() => failed.dom.window.close());
  assert.equal(failed.root.dataset.state, "error");
  assert.equal(failed.root.querySelector("[data-writing-content]").hidden, true);
  failed.root.querySelector("[data-writing-retry]").click();
  await tick();
  assert.equal(failed.root.dataset.state, "complete");
});

void test("历史返回早于中止请求完成时，写作统计仍恢复加载", async (t) => {
  const f = await writingFixture({ interrupted: true });
  t.after(() => f.dom.window.close());
  const content = f.root.querySelector("[data-writing-content]");
  assert.equal(f.root.dataset.state, "loading");
  assert.equal(content.hidden, false);
  assert.equal(content.getAttribute("aria-hidden"), "true");
  assert.equal(content.querySelector("button.writing-cell"), null);
  assert.equal(content.querySelector("[data-writing-total]").textContent, "–");
  f.window.dispatchEvent(new f.window.Event("pagehide"));
  f.window.dispatchEvent(new f.window.PageTransitionEvent("pageshow", { persisted: true }));
  f.interrupt();
  await tick();
  assert.equal(f.root.dataset.state, "complete");
  assert.equal(content.hasAttribute("aria-hidden"), false);
  assert.equal(content.querySelectorAll("button.writing-cell").length, 48);
  assert.equal(f.calls(), 2);
});
