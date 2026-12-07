import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import vm from "node:vm";

import { JSDOM } from "jsdom";

const navigation = stripTypeScriptTypes(
  await readFile(new URL("../../src/assets/js/photo-navigation.ts", import.meta.url), "utf8"),
)
  .replace(/^import .+;\r?\n/gm, "")
  .replace("export function", "function");
const navigationMotion = stripTypeScriptTypes(
  await readFile(new URL("../../src/assets/js/navigation-motion.ts", import.meta.url), "utf8"),
).replaceAll("export function", "function");
const tick = () => new Promise(setImmediate);
const progressSource = stripTypeScriptTypes(
  await readFile(new URL("../../src/assets/js/browse-progress.ts", import.meta.url), "utf8"),
).replaceAll("export function", "function");
const pagingSource = stripTypeScriptTypes(
  await readFile(new URL("../../src/assets/js/paged-list.ts", import.meta.url), "utf8"),
)
  .replace(/^import .+;\r?\n/gm, "")
  .replaceAll("export function", "function");

function rangeFixture({ depth = 3, scope = "/photos?page=2&group=a", anchor } = {}) {
  const dom = new JSDOM(
    `<div data-paged-list="photos"><ol data-page-items><li data-entry="a"><a href="/a.jpg">A</a></li></ol><div class="load-more"><button data-load-more>more</button><p data-page-status data-loading="loading" data-error="failed" data-retry="retry" data-restoring="restoring"></p><button data-cancel-restore hidden>stop</button></div><nav class="plugin-page-navigation"><a data-page-next href="/photos?page=3&group=a">next</a></nav></div>`,
    { url: "https://mochi.test/photos?page=2&group=a", runScripts: "outside-only" },
  );
  const w = dom.window;
  w.history.replaceState(
    {
      foreign: 42,
      mochiPhotoSizes: [["url", { width: 1, height: 2 }]],
      mochiPhotoProgress: { scope, depth, anchor },
    },
    "",
  );
  w.requestAnimationFrame = (fn) => setImmediate(() => fn(0));
  w.HTMLElement.prototype.scrollIntoView = () => {};
  const scrolls = [];
  w.scrollBy = (position) => scrolls.push(position);
  const requests = [];
  w.fetch = (url, options) =>
    new Promise((resolve, reject) => requests.push({ url: String(url), options, resolve, reject }));
  const dispose = vm.runInContext(
    `${progressSource}\n${pagingSource}\ninitPagedList();`,
    dom.getInternalVMContext(),
  );
  return {
    dom,
    w,
    requests,
    dispose,
    scrolls,
    find: (selector) => w.document.querySelector(selector),
    async respond(i, names, next = "") {
      requests[i].resolve({
        ok: true,
        url: requests[i].url,
        text: async () =>
          `<div data-paged-list="photos"><ol data-page-items>${names.map((n) => `<li data-entry="${n}"><a href="/${n}.jpg">${n}</a></li>`).join("")}</ol>${next ? `<a data-page-next href="${next}"></a>` : ""}</div>`,
      });
      await tick();
    },
  };
}

void test("图库从原生非首页继续恢复，不重读SSR首批，不增加历史记录或覆盖尺寸与外部状态", async () => {
  const f = rangeFixture();
  assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0].url, "https://mochi.test/photos?page=3&group=a");
  assert.equal(f.find("[data-page-items]").children.length, 1);
  await f.respond(0, ["a", "b"], "/photos?page=4&group=a");
  assert.equal(f.find("[data-page-items]").children.length, 2);
  assert.equal(f.requests.length, 2);
  assert.equal(f.w.document.activeElement, f.w.document.body);
  await f.respond(1, ["c"]);
  assert.equal(f.find("[data-page-items]").children.length, 3);
  assert.equal(f.w.history.length, 1);
  assert.equal(f.w.history.state.foreign, 42);
  assert.equal(f.w.history.state.mochiPhotoSizes.length, 1);
  assert.equal(f.w.history.state.mochiPhotoProgress.depth, 3);
  assert.equal(f.find("[data-paged-list]").hasAttribute("aria-busy"), false);
  f.dispose();
  f.dom.window.close();
});

void test("图库恢复失败保留首批，从失败nextUrl继续；取消及销毁丢弃迟到响应", async () => {
  const f = rangeFixture();
  f.requests[0].reject(Error("offline"));
  await tick();
  assert.equal(f.find("[data-page-items]").children.length, 1);
  assert.equal(f.find("[data-page-status]").textContent, "failed");
  f.find("[data-load-more]").click();
  assert.equal(f.requests[1].url, f.requests[0].url);
  await f.respond(1, ["b"], "/photos?page=4&group=a");
  f.find("[data-cancel-restore]").click();
  assert.equal(f.requests[2].options.signal.aborted, true);
  await f.respond(2, ["late"]);
  assert.equal(f.find("[data-page-items]").children.length, 2);
  assert.equal(f.w.history.state.mochiPhotoProgress.depth, 2);
  f.find("[data-load-more]").click();
  f.dispose();
  await f.respond(3, ["later"]);
  assert.equal(f.find("[data-page-items]").children.length, 2);
  f.dom.window.close();
});

void test("图库历史分组隔离；数据减少及重复数据仍按服务端末页收敛", async () => {
  const other = rangeFixture({ scope: "/photos?group=b" });
  assert.equal(other.requests.length, 0);
  other.dispose();
  other.dom.window.close();
  const f = rangeFixture({ depth: 7 });
  await f.respond(0, ["a"]);
  assert.equal(f.requests.length, 1);
  assert.equal(f.find("[data-page-items]").children.length, 1);
  assert.equal(f.w.history.state.mochiPhotoProgress.depth, 2);
  f.dispose();
  f.dom.window.close();
});

void test("切组失败重挂现有列表时保留已追加深度与下一页，不重复请求首个续页", async () => {
  const f = rangeFixture({ depth: 2 });
  await f.respond(0, ["b"], "/photos?page=4&group=a");
  f.dispose();
  const disposeAgain = vm.runInContext("initPagedList();", f.dom.getInternalVMContext());
  assert.equal(f.requests.length, 1);
  assert.equal(f.w.history.state.mochiPhotoProgress.depth, 2);
  f.find("[data-load-more]").click();
  assert.equal(f.requests[1].url, "https://mochi.test/photos?page=4&group=a");
  await f.respond(1, ["c"]);
  assert.equal(f.w.history.state.mochiPhotoProgress.depth, 3);
  disposeAgain();
  f.dom.window.close();
});

void test("恢复只在完成后按稳定ID定位一次；主动滚动意图与条目删除不强制拉回", async () => {
  for (const interaction of [false, true]) {
    const f = rangeFixture({ depth: 2, anchor: { id: "b", offset: 120 } });
    if (interaction) f.w.dispatchEvent(new f.w.WheelEvent("wheel", { deltaY: 100 }));
    await f.respond(0, ["b"]);
    await tick();
    await tick();
    assert.equal(f.scrolls.length, interaction ? 0 : 1);
    f.w.dispatchEvent(new f.w.Event("scroll"));
    assert.equal(f.scrolls.length, interaction ? 0 : 1);
    f.dispose();
    f.dom.window.close();
  }
  const removed = rangeFixture({ depth: 2, anchor: { id: "removed", offset: 120 } });
  await removed.respond(0, ["b"]);
  await tick();
  await tick();
  assert.equal(removed.scrolls.length, 0);
  removed.dispose();
  removed.dom.window.close();
});

void test("刷新时只恢复同一展示 URL 的实测尺寸，不使用原图尺寸或改写其他历史字段", async () => {
  const template = await readFile(new URL("../../src/photos.html", import.meta.url), "utf8");
  const bootstrap = template.match(/<script>([\s\S]*?)<\/script>/)[1];
  const dom = new JSDOM(
    '<img src="/known.jpg" data-photo-image><img src="/crop.jpg" data-photo-image>',
    {
      url: "https://mochi.test/photos",
      runScripts: "outside-only",
    },
  );
  const state = {
    foreign: 42,
    mochiPhotoSizes: [
      ["https://mochi.test/known.jpg", { width: 1200, height: 750 }],
      ["https://mochi.test/original.jpg", { width: 600, height: 900 }],
    ],
  };
  dom.window.history.replaceState(state, "");
  vm.runInContext(bootstrap, dom.getInternalVMContext());
  const [known, crop] = dom.window.document.images;
  assert.equal(known.width, 1200);
  assert.equal(known.height, 750);
  assert.equal(crop.hasAttribute("width"), false);
  assert.deepEqual(dom.window.history.state, state);
  dom.window.close();
});

void test("切组复用同一展示图片的实际尺寸，未知封面不套用原图比例", async () => {
  const dom = new JSDOM("<main></main>", {
    url: "https://mochi.test/photos",
    runScripts: "outside-only",
  });
  const source = stripTypeScriptTypes(
    await readFile(new URL("../../src/assets/js/photos.ts", import.meta.url), "utf8"),
  )
    .replace(/^import .+;\r?\n/gm, "")
    .split("onPageMount(")[0];
  const watch = vm.runInContext(`${source}\nwatchImages;`, dom.getInternalVMContext());
  const main = dom.window.document.querySelector("main");
  const insert = (src) => {
    main.innerHTML = `<a class="photo-card" href="/original.jpg"><img src="${src}" data-photo-image><span class="photo-image-error" hidden></span></a>`;
    return main.querySelector("img");
  };
  const original = insert("/original.jpg");
  watch();
  assert.equal(original.hasAttribute("width"), false);
  Object.defineProperties(original, {
    naturalWidth: { value: 1200 },
    naturalHeight: { value: 750 },
  });
  original.dispatchEvent(new dom.window.Event("load"));
  assert.equal(dom.window.history.state.mochiPhotoSizes[0][0], original.src);
  assert.equal(dom.window.history.state.mochiPhotoSizes[0][1].width, 1200);
  const revisited = insert("/original.jpg");
  watch();
  assert.equal(revisited.width, 1200);
  assert.equal(revisited.height, 750);
  const cover = insert("/crop.jpg");
  watch();
  assert.equal(cover.hasAttribute("width"), false);
  assert.equal(cover.hasAttribute("height"), false);
  cover.dispatchEvent(new dom.window.Event("error"));
  assert.equal(cover.hidden, true);
  assert.equal(cover.nextElementSibling.hidden, false);
  dom.window.close();
});

const results = (name) =>
  `<div data-photo-results tabindex="-1"><ol data-page-items><li>${name}</li></ol></div>`;
function fixture() {
  const dom = new JSDOM(
    `<header>persistent</header><main><nav class="plugin-filters"><a href="/photos">All</a><a href="/photos?group=a">A</a><a href="/photos?group=b">B</a></nav><p role="status" class="sr-only" data-photo-status data-selected="Selected {0}" data-error="retry"></p>${results("initial")}</main>`,
    { url: "https://mochi.test/photos", runScripts: "outside-only" },
  );
  const requests = [];
  dom.window.matchMedia = () => ({ matches: false });
  const lifecycle = new dom.window.AbortController();
  dom.window.gallerySignal = lifecycle.signal;
  const renderedUrls = [];
  dom.window.document.addEventListener("mochi:photo-route", () => {
    renderedUrls.push(dom.window.location.pathname + dom.window.location.search);
  });
  let mounts = 0;
  let disposals = 0;
  dom.window.fetch = (url, options) =>
    new Promise((resolve, reject) =>
      requests.push({
        url: String(url),
        signal: options.signal,
        reject,
        resolve: (html = results("new"), ok = true, resolvedUrl = String(url)) =>
          resolve({ ok, url: resolvedUrl, text: async () => html }),
      }),
    );
  dom.window.mount = () => {
    mounts++;
    return () => {
      disposals++;
    };
  };
  vm.runInContext(
    `${navigationMotion}\n${navigation}; initPhotoNavigation(document.querySelector('main'), mount, gallerySignal);`,
    dom.getInternalVMContext(),
  );
  const link = (name) =>
    [...dom.window.document.querySelectorAll("nav a")].find((a) => a.textContent === name);
  return {
    dom,
    requests,
    renderedUrls,
    lifecycle,
    link,
    click(name) {
      link(name).click();
    },
    text: () => dom.window.document.querySelector("[data-photo-results]").textContent,
    get mounts() {
      return mounts;
    },
    get disposals() {
      return disposals;
    },
  };
}

void test("分组滚轮在首尾及无溢出时仍阻止页面滚动，保留缩放手势", () => {
  const f = fixture();
  const filters = f.dom.window.document.querySelector("nav");
  for (const deltaY of [-100, 100]) {
    const event = new f.dom.window.WheelEvent("wheel", { deltaY, bubbles: true, cancelable: true });
    filters.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
  }
  const zoom = new f.dom.window.WheelEvent("wheel", {
    deltaY: 100,
    ctrlKey: true,
    cancelable: true,
  });
  filters.dispatchEvent(zoom);
  assert.equal(zoom.defaultPrevented, false);
  f.dom.window.close();
});

void test("图库只在成功后替换结果并更新URL；筛选栏和焦点保留", async () => {
  const f = fixture();
  const nav = f.dom.window.document.querySelector("nav");
  f.link("A").focus();
  f.click("A");
  const status = f.dom.window.document.querySelector("[data-photo-status]");
  assert.equal(status.textContent, "", "切组期间不显示加载文案");
  assert.equal(f.link("A").hasAttribute("aria-busy"), false, "快请求不闪现分组等待反馈");
  assert.equal(f.dom.window.document.querySelector("main").getAttribute("aria-busy"), "true");
  assert.equal(f.text(), "initial");
  assert.equal(f.dom.window.location.search, "");
  f.requests[0].resolve(results("A照片"));
  await tick();
  assert.equal(f.text(), "A照片");
  assert.equal(status.textContent, "Selected A");
  assert.ok(status.classList.contains("sr-only"), "完成播报不占据图库布局");
  assert.equal(f.dom.window.document.querySelector("main").hasAttribute("aria-busy"), false);
  assert.equal(f.dom.window.location.search, "?group=a");
  assert.equal(f.dom.window.document.querySelector("nav"), nav);
  assert.equal(f.dom.window.document.activeElement, f.link("A"));
  assert.equal(f.link("A").getAttribute("aria-current"), "page");
  assert.deepEqual(f.renderedUrls, ["/photos?group=a"]);
  assert.equal(nav.hasAttribute("data-navigation-enter"), false);
  assert.equal(
    f.dom.window.document.querySelector("[data-photo-results][data-navigation-enter]") !== null,
    true,
  );
  assert.equal(f.mounts, 2);
  assert.equal(f.disposals, 1);
  f.dom.window.close();
});

void test("慢切组只标记当前目标，中止或迟到的请求不覆盖结果和完成播报", async (t) => {
  const f = fixture();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  f.dom.window.setTimeout = setTimeout;
  f.dom.window.clearTimeout = clearTimeout;
  f.click("A");
  t.mock.timers.tick(299);
  assert.equal(f.link("A").hasAttribute("aria-busy"), false);
  t.mock.timers.tick(1);
  assert.equal(f.link("A").getAttribute("aria-busy"), "true");
  assert.equal(f.link("All").getAttribute("aria-current"), "page");
  f.click("B");
  assert.equal(f.requests[0].signal.aborted, true);
  assert.equal(f.link("A").hasAttribute("aria-busy"), false);
  t.mock.timers.tick(300);
  assert.equal(f.link("B").getAttribute("aria-busy"), "true");
  f.requests[1].resolve(results("B照片"));
  await tick();
  f.requests[0].resolve(results("A照片"));
  await tick();
  assert.equal(f.text(), "B照片");
  assert.equal(f.link("B").hasAttribute("aria-busy"), false);
  assert.equal(f.dom.window.document.querySelector("[role=status]").textContent, "Selected B");
  assert.equal(f.dom.window.location.search, "?group=b");
  assert.equal(f.mounts, 2);
  f.dom.window.close();
});

void test("分组重定向播报实际分组，分页聚焦结果且不重复播报分组", async () => {
  const f = fixture();
  const { document, HTMLElement } = f.dom.window;
  f.click("A");
  f.requests[0].resolve(
    '<div data-photo-results tabindex="-1"><ol data-page-items><li>全部</li></ol><nav class="plugin-page-navigation"><a href="/photos?page=2">Next</a></nav></div>',
    true,
    "https://mochi.test/photos",
  );
  await tick();
  assert.equal(document.querySelector("[role=status]").textContent, "Selected All");
  const next = document.querySelector(".plugin-page-navigation a");
  let scrolled;
  HTMLElement.prototype.scrollIntoView = function () {
    scrolled = this;
  };
  next.focus();
  next.click();
  f.requests[1].resolve(results("第二页"));
  await tick();
  assert.equal(f.text(), "第二页");
  assert.equal(document.querySelector("[role=status]").textContent, "");
  assert.equal(document.activeElement, document.querySelector("[data-photo-results]"));
  assert.equal(scrolled, document.activeElement);
  f.dom.window.close();
});

void test("失败和非图库响应保留现有结果、URL并允许重试", async () => {
  for (const html of ["<h1>login</h1>", null]) {
    const f = fixture();
    f.click("A");
    if (html) f.requests[0].resolve(html);
    else f.requests[0].reject(new Error("offline"));
    await tick();
    assert.equal(f.text(), "initial");
    assert.equal(f.dom.window.location.search, "");
    assert.equal(f.dom.window.document.querySelector("[data-photo-status]").textContent, "retry");
    assert.equal(
      f.dom.window.document.querySelector("[role=status]").classList.contains("sr-only"),
      false,
    );
    f.click("A");
    assert.equal(f.dom.window.document.querySelector("[data-photo-status]").textContent, "");
    f.requests[1].resolve(results("recovered"));
    await tick();
    assert.equal(f.text(), "recovered");
    assert.equal(
      f.dom.window.document.querySelector("[data-photo-status]").textContent,
      "Selected A",
    );
    f.dom.window.close();
  }
});

void test("后退恢复URL对应的分组，不增加历史记录；修饰键保留原生导航", async () => {
  const f = fixture();
  f.click("A");
  f.requests[0].resolve();
  await tick();
  f.dom.window.history.replaceState(null, "", "/photos");
  const length = f.dom.window.history.length;
  f.dom.window.dispatchEvent(new f.dom.window.PopStateEvent("popstate"));
  f.requests[1].resolve(results("all"));
  await tick();
  assert.equal(f.text(), "all");
  assert.equal(f.dom.window.history.length, length);
  assert.equal(f.link("All").getAttribute("aria-current"), "page");
  assert.equal(f.dom.window.document.querySelector("[role=status]").textContent, "");
  assert.equal(f.dom.window.document.querySelector("[data-navigation-enter]"), null);
  const event = new f.dom.window.MouseEvent("click", {
    bubbles: true,
    cancelable: true,
    ctrlKey: true,
  });
  // Prevent jsdom's unimplemented full navigation after observing the handler.
  f.dom.window.document.addEventListener("click", (e) => e.preventDefault(), { once: true });
  f.link("B").dispatchEvent(event);
  assert.equal(f.requests.length, 2);
  f.dom.window.close();
});

void test("跨到主页时取消在途分组，图库卸载后不响应其它条目的后退", async () => {
  const f = fixture();
  f.click("A");
  const { window } = f.dom;
  window.history.replaceState(null, "", "/home");
  window.dispatchEvent(new window.PopStateEvent("popstate"));
  assert.equal(f.requests[0].signal.aborted, true);
  f.lifecycle.abort();
  f.requests[0].resolve(results("late"));
  await tick();
  assert.equal(f.text(), "initial");
  assert.deepEqual(f.renderedUrls, []);
  window.history.replaceState(null, "", "/photos?group=b");
  window.dispatchEvent(new window.PopStateEvent("popstate"));
  assert.equal(f.requests.length, 1);
  window.close();
});

const photoData = stripTypeScriptTypes(
  await readFile(new URL("../../src/assets/js/photo-data.ts", import.meta.url), "utf8"),
).replaceAll("export async function", "async function");
const photoLightbox = stripTypeScriptTypes(
  await readFile(new URL("../../src/assets/js/photo-lightbox.ts", import.meta.url), "utf8"),
)
  .replace(/^import .+;\r?\n/gm, "")
  .replace("export function", "function");
const imageThumbnails = stripTypeScriptTypes(
  await readFile(new URL("../../src/assets/js/image-thumbnails.ts", import.meta.url), "utf8"),
).replaceAll("export function", "function");
const imageViewer = stripTypeScriptTypes(
  await readFile(new URL("../../src/assets/js/image-viewer.ts", import.meta.url), "utf8"),
)
  .replace(/^import .+;\r?\n/gm, "")
  .replace(/^export \{.+;\r?\n/gm, "")
  .replaceAll("export function", "function");
const apiPhoto = (id) => ({
  metadata: { name: id },
  spec: { url: `/${id}.jpg`, cover: `/${id}-cover.jpg`, displayName: id.toUpperCase() },
});
function lightboxFixture({ group = "a", ids = ["b", "c"], content = false, reduced = true } = {}) {
  const dom = new JSDOM(
    `<main data-photo-api="/apis/api.photo.halo.run/v1alpha1/photos" data-album-loading="loading" data-album-error="failed" data-retry="retry" data-thumbnails="photos">${ids.map((id) => `<a class="photo-card" href="/${id}.jpg" data-photo-id="${id}" data-photo-src="/${id}.jpg" data-photo-title="${id.toUpperCase()}"><img src="/${id}-crop.jpg"></a>`).join("")}</main>`,
    {
      url: `https://mochi.test/photos?page=2&size=2${group ? `&group=${encodeURIComponent(group)}` : ""}`,
      runScripts: "outside-only",
    },
  );
  const requests = [];
  const imageRequests = [];
  const NativeImage = dom.window.Image;
  dom.window.Image = function () {
    const image = new NativeImage();
    imageRequests.push(image);
    return image;
  };
  let viewer;
  dom.window.HTMLElement.prototype.scrollTo = function ({ left }) {
    this.scrollLeft = Math.max(0, Math.min(left, this.scrollWidth - this.clientWidth));
  };
  dom.window.HTMLElement.prototype.scrollBy = function ({ left }) {
    this.scrollTo({ left: this.scrollLeft + left });
  };
  dom.window.fetch = (url, options) =>
    new Promise((resolve, reject) =>
      requests.push({
        url: new URL(url),
        signal: options.signal,
        reject,
        resolve: (items, hasNext = false) =>
          resolve({ ok: true, json: async () => ({ items, hasNext }) }),
      }),
    );
  // PhotoSwipe supplies navigation/lifecycle; exercise our real UI and public data adapter.
  dom.window.PhotoSwipe = class {
    events = {};
    filters = {};
    refreshed = [];
    constructor(options) {
      this.options = options;
      this.currIndex = options.index;
      this.element = dom.window.document.createElement("div");
      dom.window.document.body.append(this.element);
      this.ui = {
        registerElement: ({ name, onInit }) => {
          const element = dom.window.document.createElement("div");
          element.className = `pswp__${name}`;
          this.element.append(element);
          onInit(element);
        },
      };
      viewer = this;
    }
    on(name, fn) {
      (this.events[name] ??= []).push(fn);
    }
    addFilter(name, fn) {
      this.filters[name] = fn;
    }
    getNumItems() {
      return this.options.dataSource.length;
    }
    dispatch(name, data) {
      const event = {
        ...data,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
      };
      this.events[name]?.forEach((fn) => fn(event));
      return event;
    }
    init() {
      this.isOpen = true;
      this.dispatch("beforeOpen");
      this.dispatch("uiRegister");
      this.dispatch("change");
    }
    goTo(index) {
      this.currIndex = index;
      this.dispatch("change");
    }
    updateSize() {}
    refreshSlideContent(index) {
      this.refreshed.push(index);
      this.dispatch("change");
    }
    close() {
      this.isOpen = false;
      this.dispatch("close");
      this.dispatch("destroy");
      this.element.remove();
    }
  };
  dom.window.matchMedia = () => ({ matches: reduced });
  vm.runInContext(
    `${photoData}\n${imageThumbnails}\n${imageViewer}\n${photoLightbox}`,
    dom.getInternalVMContext(),
  );
  const root = dom.window.document.querySelector("main");
  const trigger = root.querySelector("a");
  if (content) {
    dom.window.contentSlides = ids.map((id) => ({
      src: `/${id}.jpg`,
      thumbnail: `/${id}-cover.jpg`,
      alt: id,
      width: 800,
      height: 600,
    }));
    vm.runInContext(
      `const contentViewer = createImageViewer(contentSlides, document.querySelector("main a")); installImageThumbnails(contentViewer, contentSlides); contentViewer.init();`,
      dom.getInternalVMContext(),
    );
  } else dom.window.openPhotoLightbox(root, trigger);
  return {
    dom,
    root,
    trigger,
    viewer,
    requests,
    imageRequests,
    reopen: (slides) => {
      const next = dom.window.createImageViewer(slides, trigger);
      next.init();
      return next;
    },
    thumbnails: () => [...viewer.element.querySelectorAll(".photo-thumbnail")],
  };
}

void test("开启动画期间缩放不叠加过渡，打开后恢复正常时长并尊重减少动效", () => {
  for (const reduced of [false, true]) {
    const f = lightboxFixture({ content: true, reduced });
    assert.equal(f.viewer.options.zoomAnimationDuration, 0);
    assert.equal(f.viewer.options.showHideAnimationType, reduced ? "none" : "fade");
    f.viewer.dispatch("openingAnimationEnd");
    assert.equal(f.viewer.options.zoomAnimationDuration, reduced ? 0 : 200);
    f.viewer.close();
    assert.equal(f.dom.window.document.activeElement, f.trigger);
    f.dom.window.close();
  }
});

void test("灯箱不把裁剪封面或默认比例冒充原图，真实尺寸到达后才显示且关闭回焦", async () => {
  const f = lightboxFixture();
  assert.equal(f.viewer.options.dataSource.length, 2);
  assert.equal(f.viewer.options.dataSource[0].src, "/b.jpg");
  assert.equal(f.viewer.options.showHideAnimationType, "none");
  assert.equal(f.viewer.options.dataSource[0].width, 0);
  assert.equal(f.viewer.options.dataSource[0].height, 0);
  const content = { data: f.viewer.filters.itemData(f.viewer.options.dataSource[0]), index: 0 };
  f.viewer.dispatch("contentLoad", { content });
  assert.match(content.element.textContent, /Loading image/);
  const image = f.imageRequests[0];
  Object.defineProperties(image, { naturalWidth: { value: 800 }, naturalHeight: { value: 1200 } });
  image.onload();
  await tick();
  assert.equal(f.viewer.options.dataSource[0].width, 800);
  assert.equal(f.viewer.options.dataSource[0].height, 1200);
  assert.deepEqual(f.viewer.refreshed, [0]);
  image.onload();
  await tick();
  assert.deepEqual(f.viewer.refreshed, [0], "不重复刷新已纠正的尺寸");
  f.viewer.close();
  assert.equal(f.dom.window.document.activeElement, f.trigger);
  assert.equal(
    f.dom.window.document.documentElement.classList.contains("photo-lightbox-open"),
    false,
  );
  f.dom.window.close();
});

void test("从第二页打开也按当前组补齐全部分页，保留当前照片并支持缩略图和键盘切换", async () => {
  const f = lightboxFixture({ group: "a & b" });
  f.viewer.dispatch("openingAnimationEnd");
  assert.equal(f.requests[0].url.searchParams.get("group"), "a & b");
  assert.equal(f.requests[0].url.searchParams.get("page"), "1");
  f.requests[0].resolve([apiPhoto("a"), apiPhoto("b")], true);
  await tick();
  assert.equal(f.requests[1].url.searchParams.get("page"), "2");
  f.requests[1].resolve([apiPhoto("c"), apiPhoto("d")]);
  await tick();
  assert.equal(f.viewer.options.dataSource.length, 4);
  assert.equal(f.viewer.currIndex, 1);
  assert.equal(f.viewer.element.querySelector(".pswp__photo-title").textContent, "B");
  assert.equal(f.thumbnails().length, 4);
  assert.equal(f.thumbnails()[1].getAttribute("aria-current"), "true");
  f.thumbnails()[3].click();
  assert.equal(f.viewer.currIndex, 3);
  f.thumbnails()[3].dispatchEvent(
    new f.dom.window.KeyboardEvent("keydown", { key: "Home", bubbles: true }),
  );
  assert.equal(f.viewer.currIndex, 0);
  assert.equal(f.dom.window.document.activeElement, f.thumbnails()[0]);
  assert.equal(f.viewer.element.querySelectorAll("a").length, 0, "灯箱没有详情或原图跳转入口");
  f.viewer.close();
  f.dom.window.close();
});

void test("全部范围不附带分组，清单失败保留照片且重试后补齐；数量确认前不展示临时总数", async () => {
  const f = lightboxFixture({ group: "", ids: ["b"] });
  assert.equal(f.viewer.element.querySelector(".pswp__album-counter").textContent, "…");
  f.viewer.dispatch("openingAnimationEnd");
  assert.equal(f.requests[0].url.searchParams.has("group"), false);
  f.requests[0].reject(new Error("offline"));
  await tick();
  assert.equal(f.viewer.options.dataSource.length, 1);
  assert.equal(f.viewer.element.querySelector('[role="status"]').textContent, "failed");
  f.viewer.element.querySelector(".photo-album-status > button").click();
  f.requests[1].resolve([apiPhoto("b")]);
  await tick();
  assert.equal(f.viewer.element.querySelector(".photo-thumbnail-list").hidden, true);
  assert.equal(f.viewer.element.querySelector(".pswp__album-counter").textContent, "1 / 1");
  f.viewer.close();
  f.dom.window.close();
});

void test("完整清单中的原图地址变化时失效旧内容，不复用旧资源尺寸", async () => {
  const f = lightboxFixture({ ids: ["b"] });
  f.viewer.options.dataSource[0].width = 800;
  f.viewer.options.dataSource[0].height = 1200;
  f.viewer.dispatch("openingAnimationEnd");
  const changed = apiPhoto("b");
  changed.spec.url = "/new-b.jpg";
  f.requests[0].resolve([changed]);
  await tick();
  assert.equal(f.viewer.options.dataSource[0].width, 0);
  assert.equal(f.viewer.options.dataSource[0].height, 0);
  assert.deepEqual(f.viewer.refreshed, [0]);
  f.viewer.close();
  f.dom.window.close();
});

void test("关闭时中止整组请求，晚到的响应不再更新灯箱或发起下一页", async () => {
  const f = lightboxFixture();
  f.viewer.dispatch("openingAnimationEnd");
  f.viewer.close();
  assert.equal(f.requests[0].signal.aborted, true);
  f.requests[0].resolve([apiPhoto("a")], true);
  await tick();
  assert.equal(f.requests.length, 1);
  assert.equal(f.viewer.options.dataSource.length, 2);
  f.dom.window.close();
});

void test("缩略图滚轮和两侧箭头只滚动底栏，图片尺寸刷新不抢回滚动位置", () => {
  const f = lightboxFixture();
  const rail = f.viewer.element.querySelector(".photo-thumbnail-rail");
  const strip = f.viewer.element.querySelector(".photo-thumbnail-list");
  Object.defineProperties(rail, { clientWidth: { value: 400 } });
  Object.defineProperties(strip, { clientWidth: { value: 300 }, scrollWidth: { value: 1600 } });
  f.viewer.dispatch("resize");
  assert.equal(
    f.viewer.element.querySelectorAll(".photo-thumbnail-scroll:not([hidden])").length,
    2,
  );
  const wheel = new f.dom.window.WheelEvent("wheel", {
    deltaY: 120,
    bubbles: true,
    cancelable: true,
  });
  rail.dispatchEvent(wheel);
  assert.equal(wheel.defaultPrevented, true);
  assert.equal(strip.scrollLeft, 120);
  assert.equal(f.viewer.currIndex, 0);
  f.viewer.dispatch("change");
  assert.equal(strip.scrollLeft, 120, "同一图片的内容刷新不能把手动滚动位置拉回选中项");
  f.viewer.element.querySelectorAll(".photo-thumbnail-scroll")[1].click();
  assert.equal(strip.scrollLeft, 345);
  f.viewer.close();
  f.dom.window.close();
});

void test("适应窗口时滚轮每个手势只翻一张，处理行/页单位、惯性、首尾；放大和Ctrl滚轮交还库", () => {
  const f = lightboxFixture({ ids: ["a", "b", "c"] });
  const area = f.dom.window.document.createElement("div");
  area.className = "pswp__scroll-wrap";
  f.viewer.element.append(area);
  f.viewer.currSlide = { currZoomLevel: 1, zoomLevels: { initial: 1 } };
  let now = 0;
  f.dom.window.performance.now = () => now;
  const fire = (values = {}) => {
    let result;
    area.addEventListener(
      "wheel",
      (e) => {
        result = f.viewer.dispatch("wheel", { originalEvent: e });
      },
      { once: true },
    );
    area.dispatchEvent(
      new f.dom.window.WheelEvent("wheel", {
        deltaY: 100,
        bubbles: true,
        cancelable: true,
        ...values,
      }),
    );
    return result;
  };
  fire();
  assert.equal(f.viewer.currIndex, 1);
  for (let i = 0; i < 20; i++) {
    now += 16;
    fire({ deltaY: 8 });
  }
  assert.equal(f.viewer.currIndex, 1);
  now += 300;
  fire({ deltaY: 3, deltaMode: 1 });
  assert.equal(f.viewer.currIndex, 2);
  now += 300;
  fire();
  assert.equal(f.viewer.currIndex, 2);
  now += 300;
  fire({ deltaY: -1, deltaMode: 2 });
  assert.equal(f.viewer.currIndex, 1);
  now += 300;
  assert.equal(fire({ ctrlKey: true }).defaultPrevented, false);
  f.viewer.currSlide.currZoomLevel = 2;
  assert.equal(fire().defaultPrevented, false);
  assert.equal(f.viewer.currIndex, 1);
  f.viewer.close();
  f.dom.window.close();
});

void test("未知原图失败有重试及原图访问，关闭后迟到尺寸不复活预览", () => {
  const f = lightboxFixture();
  const content = { data: f.viewer.filters.itemData(f.viewer.options.dataSource[0]), index: 0 };
  f.viewer.dispatch("contentLoad", { content });
  f.imageRequests[0].onerror();
  assert.equal(content.element.querySelector("button").hidden, false);
  assert.equal(content.element.querySelector("a").href, "https://mochi.test/b.jpg");
  content.element.querySelector("button").click();
  assert.equal(f.imageRequests.length, 2);
  const late = f.imageRequests[1].onload;
  f.viewer.close();
  late();
  assert.equal(f.viewer.refreshed.length, 0);
  assert.equal(f.dom.window.document.activeElement, f.trigger);
  f.dom.window.close();
});

void test("内容多图复用缩略栏，不查询图库或显示相册等待，点击与键盘同步选中且关闭回焦", () => {
  const f = lightboxFixture({ ids: ["a", "b", "c"], content: true });
  assert.equal(f.requests.length, 0);
  assert.equal(f.viewer.element.querySelector(".photo-album-status"), null);
  assert.equal(f.viewer.element.querySelector('[role="status"]'), null);
  assert.equal(f.thumbnails().length, 3);
  assert.equal(f.thumbnails()[0].getAttribute("aria-current"), "true");
  f.thumbnails()[1].click();
  assert.equal(f.viewer.currIndex, 1);
  assert.equal(f.thumbnails()[1].tabIndex, 0);
  assert.equal(f.thumbnails()[0].tabIndex, -1);
  f.thumbnails()[1].dispatchEvent(
    new f.dom.window.KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }),
  );
  assert.equal(f.viewer.currIndex, 2);
  assert.equal(f.dom.window.document.activeElement, f.thumbnails()[2]);
  f.viewer.refreshSlideContent(2);
  assert.equal(f.dom.window.document.activeElement, f.thumbnails()[2], "尺寸到达不重建控件或夺焦");
  f.viewer.close();
  assert.equal(f.dom.window.document.activeElement, f.trigger);
  f.dom.window.close();
});

void test("同文档重开成功原图复用真实尺寸与原图占位，不重新测量；不同资源和失败不冒用", () => {
  const f = lightboxFixture();
  const data = f.viewer.options.dataSource[0];
  const content = { data: f.viewer.filters.itemData(data), index: 0 };
  f.viewer.dispatch("contentLoad", { content });
  const image = f.imageRequests[0];
  Object.defineProperties(image, { naturalWidth: { value: 800 }, naturalHeight: { value: 1200 } });
  image.onload();
  f.viewer.close();
  const next = f.reopen([{ ...data, width: 0, height: 0 }]);
  const warm = next.filters.itemData({ ...data, width: 0, height: 0 });
  assert.equal(warm.width, 800);
  assert.equal(warm.height, 1200);
  assert.equal(warm.msrc, data.src);
  assert.notEqual(warm.type, "html");
  next.dispatch("contentLoad", { content: { data: warm, index: 0 } });
  assert.equal(f.imageRequests.length, 1, "尺寸读取不重新创建 Image 请求");
  assert.equal(
    next.filters.itemData({ ...data, src: "/new.jpg", width: 0, height: 0 }).type,
    "html",
  );
  next.dispatch("loadComplete", { content: { data: warm }, isError: true });
  assert.equal(
    next.filters.itemData({ ...data, width: 0, height: 0 }).type,
    "html",
    "失败撤销成功记忆，仍可重新读取",
  );
  next.close();
  f.dom.window.close();
});

void test("库正常加载完成也记录真实原图尺寸供同文档重开复用", () => {
  const f = lightboxFixture({ content: true });
  const data = f.viewer.options.dataSource[0];
  const image = f.dom.window.document.createElement("img");
  Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 750 } });
  f.viewer.dispatch("loadComplete", { content: { data, element: image } });
  f.viewer.close();
  const next = f.reopen([{ ...data, width: 0, height: 0 }]);
  assert.equal(next.filters.itemData({ ...data, width: 0, height: 0 }).width, 1000);
  next.close();
  f.dom.window.close();
});
