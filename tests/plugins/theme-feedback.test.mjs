import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import vm from "node:vm";

import { JSDOM } from "jsdom";

import { createMessageRenderer } from "../../src/assets/js/message-content.ts";
import { MessageFeed, messagePaper } from "../../src/assets/js/message-state.ts";
import { soundConfirmation } from "../../src/assets/js/sound.ts";
import { showToast } from "../../src/assets/js/toast.ts";
import { mountToasts } from "../helpers/toast-fixture.mjs";

const source = async (file) =>
  stripTypeScriptTypes(
    await readFile(new URL(`../../src/assets/js/${file}.ts`, import.meta.url), "utf8"),
  )
    .replace(/^import .*;\n/gm, "")
    .replaceAll("export function", "function")
    .replaceAll("export const", "const");
const linksSource = await source("links");
const momentsSource = await source("moments");
const messageSource = await source("message");
const progressSource = await source("browse-progress");
const friendFeedSource = await source("friend-feed");
const soundSource = await source("sound");
const messageTemplate = (
  await readFile(new URL("../../src/page_message.html", import.meta.url), "utf8")
).match(/<template data-message-card-template>[\s\S]*?<\/template>/)[0];
const tick = () => new Promise(setImmediate);

await test("朋友圈按双游标续读，重试保留历史范围，公开关闭时收起文章", async () => {
  const dom = new JSDOM(
    `<div data-friend-feed data-next-date="2026-01-01T16:30:00Z" data-next-id="b" data-time-zone="Asia/Shanghai" data-error="失败" data-retry="重试" data-closed="关闭">
      <p data-feed-notice hidden></p><div data-feed-days><section data-day="2026-01-02"><h2>1月2日</h2><div><article data-feed-id="b"></article></div></section></div>
      <template data-feed-entry-template><article><span class="feed-source"></span><img><time></time><h3><a></a></h3><p class="feed-excerpt"></p></article></template>
      <template data-feed-sites><span data-site="garden">林间拾语</span></template><button data-feed-more>更早的文章</button><p data-feed-status></p></div>`,
    { url: "https://mochi.test/friends", runScripts: "outside-only" },
  );
  const { window } = dom;
  const doc = window.document;
  const signal = new window.AbortController();
  const requests = [];
  window.onPageMount = (mount) => mount(signal.signal);
  window.history.replaceState({ mochiFriendFeed: { scope: "/friends", depth: 2 } }, "");
  window.fetch = (url, options) =>
    new Promise((respond) => requests.push({ url: new URL(url, doc.baseURI), options, respond }));
  vm.runInContext(`${progressSource}\n${friendFeedSource}`, dom.getInternalVMContext());
  const button = doc.querySelector("button");
  const item = {
    id: "a",
    linkName: "garden",
    title: "<em>标题</em>",
    publishedAt: "2026-01-01T16:30:00Z",
  };
  try {
    assert.deepEqual(Object.fromEntries(requests[0].url.searchParams), {
      limit: "12",
      beforePublishedAt: item.publishedAt,
      beforeId: "b",
    });
    assert.equal(requests[0].options.credentials, "omit");
    requests[0].respond({ ok: false, status: 503 });
    await tick();
    assert.equal(button.textContent, "重试");
    assert.equal(window.history.state.mochiFriendFeed.depth, 2);
    button.click();
    assert.equal(requests[1].url.href, requests[0].url.href);
    requests[1].respond({
      ok: true,
      json: async () => ({
        items: [{ ...item, id: "b" }, item],
        hasNext: true,
        nextBeforeId: "a",
        nextBeforePublishedAt: item.publishedAt,
      }),
    });
    await tick();
    assert.equal(doc.querySelectorAll("[data-day]").length, 1);
    assert.equal(doc.querySelectorAll("[data-feed-id]").length, 2);
    const row = doc.querySelector('[data-feed-id="a"]');
    assert.equal(row.querySelector("time").textContent, "00:30");
    assert.equal(row.querySelector(".feed-source").textContent, "林间拾语");
    assert.equal(row.querySelector("h3").textContent, item.title);
    assert.equal(row.querySelector("em, a[href], img[src]"), null);
    button.click();
    assert.equal(requests[2].url.searchParams.get("beforeId"), "a");
    requests[2].respond({ status: 404, ok: false });
    await tick();
    assert.equal(doc.querySelectorAll("[data-feed-id]").length, 0);
    assert.equal(doc.querySelector("[data-feed-notice]").textContent, "关闭");
    assert.equal(button.hidden, true);
  } finally {
    signal.abort();
    window.close();
  }
});

await test("HTML Audio 回退在关闭时不加载，共享音轨且跳过未就绪音效", async () => {
  const tracks = [];
  const played = [];
  class Audio {
    paused = true;
    readyState = 0;
    constructor() {
      tracks.push(this);
    }
    pause() {
      this.paused = true;
    }
    play() {
      played.push(this.src);
      this.paused = false;
      return Promise.resolve();
    }
  }
  function makePlayer(soundEnabled) {
    return vm.runInNewContext(`${soundSource};({createSoundPlayer,setSoundMuted});`, {
      Audio,
      document: {
        documentElement: { dataset: { soundEnabled, soundBase: "/sounds" } },
        addEventListener() {},
      },
      window: { setTimeout, clearTimeout, addEventListener() {} },
      HTMLMediaElement: { HAVE_FUTURE_DATA: 3 },
    });
  }
  makePlayer("false").createSoundPlayer()("open");
  assert.equal(tracks.length, 0);
  const player = makePlayer("true");
  const navigation = player.createSoundPlayer();
  const controlCenter = player.createSoundPlayer();
  assert.equal(tracks.length, 6);
  navigation("open");
  tracks.forEach((track) => {
    track.readyState = 3;
  });
  await tick();
  assert.deepEqual(played, []);
  navigation("open");
  controlCenter("open");
  assert.deepEqual(played, ["/sounds/panel-open.mp3"]);
  controlCenter("close");
  assert.deepEqual(played, ["/sounds/panel-open.mp3", "/sounds/panel-close.mp3"]);
  assert.deepEqual(
    tracks.filter((track) => !track.paused).map((track) => track.src),
    ["/sounds/panel-close.mp3"],
  );
  player.setSoundMuted(true);
  assert.equal(
    tracks.every((track) => track.paused),
    true,
  );
  navigation("click");
  assert.equal(played.length, 2);
});

await test("Web Audio 不补播冷启动，按优先级与实际时长衔接，静音立即中止", async () => {
  const starts = [];
  const stops = [];
  const requests = [];
  const gestures = new Map();
  const storage = new Map([["mochi.sound-muted", "1"]]);
  let context;
  class AudioContext {
    state = "suspended";
    currentTime = 0;
    constructor() {
      context = this;
    }
    resume() {
      this.state = "running";
      return Promise.resolve();
    }
    decodeAudioData(bytes) {
      return Promise.resolve({ duration: 0.2, file: bytes });
    }
    createGain() {
      return {
        connect() {},
        gain: { cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime() {} },
      };
    }
    createBufferSource() {
      return {
        connect(gain) {
          return gain;
        },
        start(at, offset) {
          starts.push({ file: this.buffer.file, at, offset });
        },
        stop(at) {
          stops.push(at);
        },
      };
    }
  }
  const player = vm.runInNewContext(`${soundSource};({createSoundPlayer,setSoundMuted});`, {
    AudioContext,
    document: {
      documentElement: { dataset: { soundEnabled: "true", soundBase: "/sounds" } },
      addEventListener: (event, handler) => gestures.set(event, handler),
    },
    window: { AudioContext, addEventListener() {} },
    localStorage: {
      getItem: (key) => storage.get(key),
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
    fetch: async (url) => {
      requests.push(url);
      return { ok: true, arrayBuffer: async () => url };
    },
  });
  const play = player.createSoundPlayer();
  assert.equal(requests.length, 0);
  player.setSoundMuted(false);
  play("open");
  await tick();
  assert.equal(requests.length, 6);
  assert.deepEqual(starts, []);
  play("open");
  play("open");
  play("click");
  assert.equal(starts.length, 1);
  context.currentTime = 0.05;
  play("close");
  assert.equal(starts[1].file, "/sounds/panel-close.mp3");
  assert.equal(starts[1].at, stops[0]);
  assert.equal(Math.round(stops[0] * 1000), 58);
  context.currentTime = 0.5;
  play("lighton");
  assert.equal(starts[2].offset, 0.13);
  player.setSoundMuted(true);
  assert.equal(storage.get("mochi.sound-muted"), "1");
  assert.equal(stops.length, 2);
  context.state = "interrupted";
  gestures.get("click")({ isTrusted: true });
  assert.equal(context.state, "interrupted");
  play("click");
  assert.equal(starts.length, 3);
});

await test("历史恢复保留未能持久化的静音选择，存储正常时同步其他标签页", () => {
  const handlers = new Map();
  const key = "mochi.sound-muted";
  let saved = null;
  let canRead = true;
  let canWrite = true;
  function write(value) {
    if (!canWrite) throw new Error("storage write denied");
    saved = value;
  }
  const { isSoundMuted, setSoundMuted } = vm.runInNewContext(
    `${soundSource};({isSoundMuted,setSoundMuted});`,
    {
      document: { documentElement: { dataset: {} }, addEventListener() {} },
      window: { addEventListener: (event, handler) => handlers.set(event, handler) },
      localStorage: {
        getItem() {
          if (!canRead) throw new Error("storage read denied");
          return saved;
        },
        setItem: (_key, value) => write(value),
        removeItem: () => write(null),
      },
    },
  );
  const restore = () => handlers.get("pageshow")({ persisted: true });
  const storageEvent = (eventKey) => handlers.get("storage")({ key: eventKey });
  assert.equal(isSoundMuted(), false);

  setSoundMuted(true);
  canRead = false;
  restore();
  storageEvent(key);
  assert.equal(isSoundMuted(), true);

  canRead = true;
  canWrite = false;
  setSoundMuted(false);
  restore();
  assert.equal(isSoundMuted(), false);

  canWrite = true;
  setSoundMuted(false);
  saved = "1";
  storageEvent("another-key");
  assert.equal(isSoundMuted(), false);
  storageEvent(key);
  assert.equal(isSoundMuted(), true);
  saved = null;
  restore();
  assert.equal(isSoundMuted(), false);
  saved = "1";
  restore();
  assert.equal(isSoundMuted(), true);
  saved = null;
  storageEvent(null);
  assert.equal(isSoundMuted(), false);
});

function messageFixture({
  available = true,
  component = "comment-widget",
  defined = false,
  historyState = null,
} = {}) {
  const dom = new JSDOM(
    `<article data-message-page data-plugin-available="${available}" data-subject-name="page" data-loading="等待中" data-component-error="评论区未能加载" data-error="读取失败" data-empty="暂无留言" data-reply-count="{0} 条回复">
    <div data-message-wall></div><p data-message-status role="status">${available ? "" : "插件不可用"}</p>
    <button data-message-more hidden></button><button data-message-retry hidden>重试</button><button data-message-cancel-restore hidden>停止恢复</button>
    <section data-message-comments>${component ? `<${component}></${component}>` : "评论已关闭"}
      <p data-message-component-status></p><button data-message-component-reload hidden>刷新页面</button>
    </section>${messageTemplate}</article>`,
    { url: "https://mochi.test/message", runScripts: "outside-only" },
  );
  const { window } = dom;
  window.history.replaceState(historyState, "");
  window.requestAnimationFrame = (fn) => setImmediate(() => fn(0));
  window.HTMLElement.prototype.scrollIntoView = () => {};
  const timers = new Map();
  window.setTimeout = (fn, delay) => {
    timers.set(fn, delay);
    return fn;
  };
  window.clearTimeout = (id) => timers.delete(id);
  const requests = [];
  window.fetch = (url, options) =>
    new Promise((resolve, reject) => requests.push({ url, options, resolve, reject }));
  const page = new window.AbortController();
  Object.assign(window, {
    onPageMount: (mount) => mount(page.signal),
    MessageFeed,
    messagePaper,
    initMasonry() {},
    initMessageImages() {},
    createMessageRenderer,
  });
  const define = () => window.customElements.define(component, class extends window.HTMLElement {});
  if (defined) define();
  vm.runInContext(`${progressSource}\n${messageSource}`, dom.getInternalVMContext());
  const find = (name) => window.document.querySelector(`[data-message-${name}]`);
  return {
    dom,
    window,
    requests,
    timers,
    define,
    find,
    leave() {
      page.abort();
    },
    fire(delay) {
      for (const [fn, value] of timers)
        if (value === delay) {
          timers.delete(fn);
          fn();
        }
    },
    async respond(index, items = [], hasNext = false, extra = {}) {
      const request = requests[index];
      request.resolve({
        ok: true,
        json: async () => ({
          page: Number(request.url.searchParams.get("page")),
          items,
          hasNext,
          ...extra,
        }),
      });
      await tick();
    },
    async fail(index) {
      requests[index].reject(Error("offline"));
      await tick();
    },
    event(name) {
      window.dispatchEvent(new window.Event(name));
    },
  };
}

const note = (name, spec = {}, owner = {}) => ({
  metadata: { name },
  spec: { approved: true, content: `<p>${name}</p>`, ...spec },
  owner: { displayName: name, ...owner },
});

void test("历史范围逐批恢复，首批不等待后页；失败保留内容并从失败页继续，不持久化正文", async () => {
  const f = messageFixture({
    historyState: {
      other: 42,
      mochiPhotoSizes: [],
      mochiMessageProgress: { scope: "/message:page", depth: 3 },
    },
  });
  assert.equal(f.requests.length, 1);
  await f.respond(0, [note("a")], true);
  assert.equal(f.find("wall").children.length, 1);
  assert.equal(f.requests.length, 2);
  assert.equal(f.window.document.activeElement, f.window.document.body);
  await f.fail(1);
  assert.equal(f.find("wall").children.length, 1);
  assert.equal(f.find("retry").hidden, false);
  assert.equal(f.find("wall").getAttribute("aria-busy"), "false");
  assert.equal(f.window.history.state.mochiMessageProgress.depth, 3);
  f.find("retry").click();
  assert.equal(f.requests[2].url.searchParams.get("page"), "2");
  await f.respond(2, [note("a"), note("b")], true);
  assert.equal(f.find("wall").children.length, 2);
  await f.respond(3, [note("c")]);
  assert.equal(f.find("wall").children.length, 3);
  assert.equal(f.find("cancel-restore").hidden, true);
  assert.equal(f.window.history.state.other, 42);
  assert.deepEqual(Object.keys(f.window.history.state.mochiMessageProgress).sort(), [
    "anchor",
    "depth",
    "scope",
  ]);
  f.dom.window.close();
});

void test("恢复取消及离开页面丢弃迟到响应；数据提前结束收缩范围，其他关联对象不恢复", async () => {
  const state = { mochiMessageProgress: { scope: "/message:page", depth: 4 } };
  for (const action of ["cancel", "pagehide", "leave"]) {
    const f = messageFixture({ historyState: state });
    await f.respond(0, [note("a")], true);
    if (action === "cancel") f.find("cancel-restore").click();
    else if (action === "pagehide") f.event("pagehide");
    else {
      f.leave();
      f.event("halo:comment:created");
      f.event("halo:comment-reply:created");
    }
    assert.equal(f.requests[1].options.signal.aborted, true);
    await f.respond(1, [note("late")], true);
    assert.equal(f.find("wall").children.length, 1);
    assert.equal(f.requests.length, 2);
    if (action === "cancel") {
      assert.equal(f.window.history.state.mochiMessageProgress.depth, 1);
      f.find("more").click();
      assert.equal(f.requests[2].url.searchParams.get("page"), "2");
      await f.respond(2, [note("b")]);
    }
    f.dom.window.close();
  }
  const ended = messageFixture({ historyState: state });
  await ended.respond(0, []);
  assert.equal(ended.find("status").textContent, "暂无留言");
  assert.equal(ended.window.history.state.mochiMessageProgress.depth, 1);
  ended.dom.window.close();
  const other = messageFixture({
    historyState: { mochiMessageProgress: { scope: "/message:other", depth: 4 } },
  });
  await other.respond(0, [note("a")], true);
  assert.equal(other.requests.length, 1);
  other.dom.window.close();
});

void test("恢复失败后手动加载一批取代旧恢复目标，不再保存未完成的深度", async () => {
  const f = messageFixture({
    historyState: { mochiMessageProgress: { scope: "/message:page", depth: 5 } },
  });
  await f.respond(0, [note("a")], true);
  await f.fail(1);
  f.find("more").click();
  await f.respond(2, [note("b")], true);
  assert.equal(f.requests.length, 3);
  assert.equal(f.find("wall").children.length, 2);
  assert.equal(f.window.history.state.mochiMessageProgress.depth, 2);
  assert.equal(f.find("retry").hidden, true);
  f.dom.window.close();
});

void test("公开墙立即读取；组件超时和迟到注册不会阻塞、重载或覆盖已显示便签", async () => {
  const f = messageFixture();
  assert.equal(f.requests.length, 1);
  assert.equal(f.find("wall").getAttribute("aria-busy"), "true");
  assert.equal(f.find("status").textContent, "");
  assert.equal(f.requests[0].url.searchParams.get("name"), "page");
  assert.equal(f.requests[0].url.searchParams.get("size"), "20");
  assert.equal(f.requests[0].options.credentials, "omit");
  assert.equal(f.requests[0].options.cache, "no-store");
  await f.respond(0, [note("首批留言")]);
  const card = f.find("wall").firstElementChild;
  assert.match(card.textContent, /首批留言/);
  assert.equal(f.find("wall").getAttribute("aria-busy"), "false");
  f.fire(250);
  assert.equal(f.find("status").textContent, "", "快速请求不闪等待提示");
  f.fire(12000);
  assert.equal(f.find("component-status").textContent, "评论区未能加载");
  assert.equal(f.find("component-reload").hidden, false);
  assert.equal(f.find("comments").hasAttribute("aria-busy"), false);
  assert.equal(f.find("status").textContent, "");
  f.define();
  await tick();
  assert.equal(f.find("component-status").textContent, "");
  assert.equal(f.find("component-reload").hidden, true);
  assert.equal(f.find("wall").firstElementChild, card);
  assert.equal(f.requests.length, 1);
  assert.equal(f.timers.size, 0);
  f.dom.window.close();
});

void test("墙请求等待、失败及空结果独立于已注册评论组件，失败可重试", async () => {
  const f = messageFixture({ component: "comment-next", defined: true });
  await tick();
  f.fire(250);
  assert.equal(f.find("status").textContent, "等待中");
  await f.fail(0);
  assert.equal(f.find("status").textContent, "读取失败");
  assert.equal(f.find("wall").getAttribute("aria-busy"), "false");
  assert.equal(f.find("retry").hidden, false);
  assert.equal(f.find("component-status").textContent, "");
  assert.equal(f.find("component-reload").hidden, true);
  f.find("retry").click();
  f.find("retry").click();
  assert.equal(f.requests.length, 2);
  await f.respond(1);
  assert.equal(f.find("status").textContent, "暂无留言");
  assert.equal(f.find("retry").hidden, true);
  assert.equal(f.find("wall").getAttribute("aria-busy"), "false");
  assert.equal(f.timers.size, 0);
  f.dom.window.close();
});

void test("插件不可用不读取；关闭评论但插件可用时仍能读取公开墙", async () => {
  const unavailable = messageFixture({ available: false, component: null });
  unavailable.event("halo:comment:created");
  unavailable.find("retry").click();
  assert.equal(unavailable.requests.length, 0);
  assert.equal(unavailable.find("status").textContent, "插件不可用");
  assert.equal(unavailable.timers.size, 0);
  unavailable.dom.window.close();
  const closed = messageFixture({ component: null });
  await closed.respond(0, [note("公开留言")]);
  assert.equal(closed.find("wall").children.length, 1);
  assert.equal(closed.find("comments").hasAttribute("aria-busy"), false);
  assert.equal(closed.find("component-reload").hidden, true);
  assert.equal(closed.timers.size, 0);
  closed.dom.window.close();
});

void test("整页被筛除时保持等待到后页，不提前宣告空结果", async () => {
  const f = messageFixture({ defined: true });
  await f.respond(
    0,
    [note("管理员", {}, { role: "admin" }), note("待审", { approved: false })],
    true,
  );
  assert.equal(f.requests.length, 2);
  assert.equal(f.requests[1].url.searchParams.get("page"), "2");
  assert.equal(f.find("wall").children.length, 0);
  assert.equal(f.find("status").textContent, "");
  assert.equal(f.find("wall").getAttribute("aria-busy"), "true");
  f.fire(250);
  await f.respond(1, [note("访客")]);
  assert.equal(f.find("wall").children.length, 1);
  assert.equal(f.find("status").textContent, "");
  assert.equal(f.find("wall").getAttribute("aria-busy"), "false");
  f.dom.window.close();
});

void test("追加、公开事件刷新及重试保留旧节点；迟到失败不覆盖更新请求", async () => {
  const f = messageFixture({ defined: true });
  await f.respond(0, [note("a")], true);
  const card = f.find("wall").firstElementChild;
  f.find("more").click();
  assert.equal(f.find("wall").firstElementChild, card);
  await f.respond(1, [note("b")]);
  assert.equal(f.find("wall").children.length, 2);
  f.event("halo:comment:created");
  f.fire(250);
  assert.equal(f.find("status").textContent, "", "已有内容无需插入等待行");
  await f.fail(2);
  assert.equal(f.find("wall").children.length, 2);
  assert.equal(f.find("retry").hidden, false);
  f.find("retry").click();
  f.event("halo:comment:created");
  assert.equal(f.requests[3].options.signal.aborted, true);
  await f.fail(3);
  assert.equal(f.find("status").textContent, "");
  assert.equal(f.find("wall").getAttribute("aria-busy"), "true");
  await f.respond(4, [note("a")], true);
  await f.respond(5, [note("b")]);
  assert.equal(f.find("wall").children.length, 2);
  assert.equal(f.find("wall").firstElementChild, card);
  assert.equal(f.find("retry").hidden, true);
  assert.equal(f.find("wall").getAttribute("aria-busy"), "false");
  f.dom.window.close();
});

void test("原生回复事件校正公开总数；返回页面刷新不依赖组件注册", async () => {
  const f = messageFixture();
  await f.respond(0, [note("a")]);
  const card = f.find("wall").firstElementChild;
  f.event("halo:comment-reply:created");
  assert.match(f.requests[1].url.pathname, /comments\/a\/replies$/);
  await f.respond(1, [], false, { total: 2 });
  assert.equal(card.querySelector("[data-message-count]").textContent, "2 条回复");
  f.event("pagehide");
  f.window.dispatchEvent(new f.window.PageTransitionEvent("pageshow", { persisted: true }));
  assert.equal(f.requests.length, 4, "返回同时重读墙与已知回复总数");
  await f.respond(2, [note("a")]);
  await f.respond(3, [], false, { total: 1 });
  assert.equal(f.find("wall").firstElementChild, card);
  assert.equal(card.querySelector("[data-message-count]").textContent, "1 条回复");
  assert.equal(f.find("wall").getAttribute("aria-busy"), "false");
  f.dom.window.close();
});

function linkFixture(search = "") {
  const dom = new JSDOM(
    `<main class="links-page"><button data-open-link-application>申请</button>
    <dialog id="link-application-dialog" autofocus data-test-modal></dialog>
    <section data-link-panel><h2>申请友链</h2><button data-close-link-application>关闭</button>
      <div data-link-application data-success="申请已提交，等待审核" data-error="提交失败" data-captcha-error="验证码错误" data-sending="正在提交">
        <p data-form-status role="status" tabindex="-1" hidden></p>
        <form id="link-application-form" action="https://mochi.test/links/apply" data-link-form><input name="displayName" value="测试站点"><input name="captchaCode" value="invalid">
          <img data-captcha-image><button type="button" data-captcha-refresh>刷新</button><p data-captcha-status></p>
        </form>
      </div>
      <button type="submit" form="link-application-form">提交</button>
    </section></main><footer><div class="footer-base"></div></footer>`,
    { url: `https://mochi.test/links${search}`, runScripts: "outside-only" },
  );
  const { window } = dom;
  const { document } = window;
  const toast = mountToasts(window);
  let viewportHeight = 800;
  let pageHeight = 940;
  let footerStart = 780;
  let footerRight = 160;
  let contentResized;
  let observerDisconnected = false;
  Object.defineProperties(document.documentElement, {
    clientHeight: { get: () => viewportHeight },
    scrollHeight: { get: () => pageHeight },
  });
  document.querySelector(".footer-base").getBoundingClientRect = () => ({
    top: footerStart - window.scrollY,
    left: 0,
    right: footerRight,
  });
  document.querySelector("[data-open-link-application]").getBoundingClientRect = () => ({
    left: 100,
    right: 140,
  });
  window.ResizeObserver = class {
    constructor(callback) {
      contentResized = callback;
    }
    observe() {}
    disconnect() {
      observerDisconnected = true;
    }
  };
  const dialog = document.querySelector("dialog");
  dialog.showModal = () => {
    dialog.open = true;
    dialog.tabIndex = -1;
    dialog.querySelector("[data-close-link-application]").focus();
  };
  dialog.close = () => {
    dialog.open = false;
    dialog.dispatchEvent(new window.Event("close"));
  };
  let result = "success";
  let delayed;
  const requests = [];
  window.fetch = async (url, options) => {
    requests.push({ url, options });
    if (url === "/links/apply/captcha") return { ok: true, blob: async () => new window.Blob() };
    if (result === "delayed")
      return new Promise((resolve) => {
        delayed = resolve;
      });
    if (result === "offline") throw Error("offline");
    return { ok: true, url: `https://mochi.test/links?applied=${result}` };
  };
  window.URL.createObjectURL = () => "blob:captcha";
  window.URL.revokeObjectURL = () => {};
  window.showToast = showToast;
  window.soundConfirmation = soundConfirmation;
  const visit = new window.AbortController();
  window.onPageMount = (mount) => mount(visit.signal);
  vm.runInContext(linksSource, dom.getInternalVMContext());
  const form = document.querySelector("form");
  const submit = document.querySelector('[type="submit"]');
  return {
    dom,
    window,
    document,
    dialog,
    toast,
    form,
    submit,
    requests,
    get observerDisconnected() {
      return observerDisconnected;
    },
    leave() {
      visit.abort();
      document.querySelector(".links-page").remove();
    },
    resizeViewport(height) {
      viewportHeight = height;
      window.dispatchEvent(new window.Event("resize"));
    },
    resizeContent(height, footerTop, right = 160) {
      pageHeight = height;
      footerStart = footerTop;
      footerRight = right;
      contentResized();
    },
    result(value) {
      result = value;
    },
    finish() {
      delayed({ ok: true, url: "https://mochi.test/links?applied=success" });
    },
    send() {
      submit.focus();
      submit.click();
    },
  };
}

void test("友链申请提交期间离开会解除滚动锁，迟到的结果不显示或刷新验证码", async () => {
  const f = linkFixture();
  try {
    f.document.querySelector("[data-open-link-application]").click();
    f.result("delayed");
    f.send();
    assert.equal(f.dialog.open, true);
    assert.equal(f.document.documentElement.classList.contains("link-dialog-open"), true);
    f.leave();
    assert.equal(f.dialog.open, false);
    assert.equal(f.document.documentElement.classList.contains("link-dialog-open"), false);
    assert.equal(f.observerDisconnected, true);
    f.finish();
    await tick();
    f.toast.frame();
    assert.equal(f.toast.host.hidden, true);
    assert.equal(f.requests.length, 1);
    assert.equal(f.requests[0].options.method, "POST");
  } finally {
    f.window.close();
  }
});

void test("友链申请例外覆盖仍可少量滚动的短页，并计算版权区占用空间", () => {
  const f = linkFixture();
  try {
    const trigger = f.document.querySelector("[data-open-link-application]");
    assert.ok(f.document.documentElement.scrollHeight > 800);
    assert.equal(trigger.hasAttribute("data-footer-in-first-viewport"), true);
    const footerSpace = () => trigger.style.getPropertyValue("--link-apply-footer-space");
    assert.equal(footerSpace(), "20px");
    f.window.scrollY = 60;
    f.window.dispatchEvent(new f.window.Event("scroll"));
    assert.equal(footerSpace(), "80px");
    f.resizeViewport(760);
    assert.equal(trigger.hasAttribute("data-footer-in-first-viewport"), false);
    assert.equal(footerSpace(), "");
    f.window.scrollY = 100;
    f.resizeViewport(760);
    assert.equal(trigger.hasAttribute("data-footer-in-first-viewport"), false);
    f.resizeContent(920, 750);
    assert.equal(trigger.hasAttribute("data-footer-in-first-viewport"), true);
    assert.equal(footerSpace(), "110px");
    f.resizeContent(920, 750, 90);
    assert.equal(trigger.hasAttribute("data-footer-in-first-viewport"), true);
    assert.equal(footerSpace(), "");
    f.resizeContent(1360, 1200);
    assert.equal(trigger.hasAttribute("data-footer-in-first-viewport"), false);
  } finally {
    f.window.close();
  }
});
void test("友链提交成功只显示 Toast；字段错误和失败仍就地，保留输入及原生提交契约", async () => {
  const f = linkFixture();
  const status = f.document.querySelector("[data-form-status]");
  const field = f.form.elements.namedItem("displayName");
  f.document.querySelector("[data-open-link-application]").click();
  f.result("error&field=displayName&message=名称无效");
  f.send();
  await tick();
  assert.equal(f.toast.host.hidden, true);
  assert.equal(status.textContent, "名称无效");
  assert.equal(status.classList.contains("sr-only"), false);
  assert.equal(field.getAttribute("aria-invalid"), "true");
  assert.equal(f.document.activeElement, field);
  assert.equal(field.value, "测试站点");
  f.result("error&field=captchaCode");
  f.send();
  await tick();
  assert.equal(status.textContent, "验证码错误");
  assert.equal(f.document.activeElement, f.form.elements.namedItem("captchaCode"));
  f.result("success");
  field.value = "修改后的名称";
  f.send();
  assert.equal(status.classList.contains("sr-only"), true, "加载不插入可见提示行");
  assert.equal(f.submit.disabled, false, "提交期间保留焦点，使用语义禁用和并发保护");
  assert.equal(f.submit.getAttribute("aria-disabled"), "true");
  await tick();
  f.toast.frame();
  assert.equal(status.hidden, true);
  assert.equal(status.textContent, "");
  assert.equal(f.toast.message.textContent, "申请已提交，等待审核");
  assert.equal(f.toast.host.parentElement, f.dialog);
  assert.equal(f.document.activeElement, f.submit);
  assert.equal(f.submit.hasAttribute("aria-disabled"), false);
  assert.equal(field.hasAttribute("aria-invalid"), false);
  assert.equal(field.value, "测试站点", "沿用原有 form.reset 行为");
  assert.equal(f.requests[0].options.method, "POST");
  assert.equal(f.requests[0].options.body.get("displayName"), "测试站点");
  f.dom.window.close();
});

void test("友链原生成功重定向和弹窗关闭后的迟到成功都不抢 Toast 焦点", async () => {
  const redirect = linkFixture("?applied=success");
  redirect.toast.frame();
  assert.equal(redirect.dialog.open, true);
  assert.equal(redirect.toast.message.textContent, "申请已提交，等待审核");
  assert.equal(redirect.document.activeElement, redirect.dialog);
  redirect.dom.window.close();

  const f = linkFixture();
  const trigger = f.document.querySelector("[data-open-link-application]");
  trigger.click();
  f.result("delayed");
  f.send();
  f.dialog.close();
  f.finish();
  await tick();
  f.toast.frame();
  assert.equal(f.dialog.open, false);
  assert.equal(f.toast.host.parentElement, f.document.body);
  assert.equal(f.document.activeElement, trigger);
  f.dom.window.close();
});

function momentFixture(alreadyLiked = false) {
  const markup = `<section class="moments-page"><div class="moments-feed"><article class="moment-card"><button data-upvote="moment-1" data-liked="已赞" data-success="点赞成功" data-repeated="你已经点过赞了" data-error="点赞失败，请重试"><span data-like-label>点赞</span><span data-like-count>2</span></button></article></div></section>`;
  const dom = new JSDOM(markup, { url: "https://mochi.test/moments", runScripts: "outside-only" });
  const { window } = dom;
  if (alreadyLiked) window.localStorage.setItem("mochi.moment-upvote.moment-1", "1");
  const toast = mountToasts(window);
  let attempt = 0;
  let finish;
  let mount;
  let scope = new window.AbortController();
  window.fetch = async () => {
    attempt++;
    return new Promise((resolve) => {
      finish = resolve;
    });
  };
  Object.assign(window, {
    showToast,
    prepareMomentMedia() {},
    initContentImages() {},
    formatMomentTime() {},
    onPageMount(callback) {
      mount = callback;
      callback(scope.signal);
    },
    createSoundPlayer: () => () => {},
  });
  vm.runInContext(momentsSource, dom.getInternalVMContext());
  const button = window.document.querySelector("button");
  return {
    dom,
    window,
    toast,
    button,
    attempts: () => attempt,
    finish: (result) => finish(result),
    leave: () => {
      scope.abort();
      window.document.querySelector(".moments-page").remove();
      scope = new window.AbortController();
      mount(scope.signal);
    },
    reopen: () => {
      window.document.body.insertAdjacentHTML("beforeend", markup);
      mount(scope.signal);
      return window.document.querySelector("[data-upvote]");
    },
  };
}

void test("瞬间点赞成功、重复及失败使用 Toast，忙碌阻止并发且重复不计数", async () => {
  const { dom, window, toast, button, attempts, finish } = momentFixture();
  button.click();
  button.click();
  assert.equal(attempts(), 1);
  assert.equal(button.getAttribute("aria-busy"), "true");
  finish({ ok: false });
  await tick();
  toast.frame();
  assert.equal(toast.message.textContent, "点赞失败，请重试");
  assert.equal(button.disabled, false);
  assert.equal(button.getAttribute("aria-busy"), "false");
  assert.equal(button.getAttribute("aria-pressed"), "false");
  assert.equal(button.querySelector("[data-like-count]").textContent, "2");
  button.click();
  finish({ ok: true });
  await tick();
  toast.frame();
  assert.equal(toast.message.textContent, "点赞成功");
  assert.equal(button.disabled, false);
  assert.equal(button.getAttribute("aria-busy"), "false");
  assert.equal(button.getAttribute("aria-pressed"), "true");
  assert.equal(window.localStorage.getItem("mochi.moment-upvote.moment-1"), "1");
  assert.equal(button.querySelector("[data-like-label]").textContent, "已赞");
  assert.equal(button.querySelector("[data-like-count]").textContent, "3");
  button.click();
  toast.frame();
  assert.equal(toast.message.textContent, "你已经点过赞了");
  assert.equal(button.querySelector("[data-like-count]").textContent, "3");
  assert.equal(attempts(), 2);
  dom.window.close();
});

void test("离开瞬间时将已提交点赞的结果同步到重新挂载的列表", async () => {
  const { dom, button, toast, attempts, finish, leave, reopen } = momentFixture();
  button.click();
  leave();
  const reopened = reopen();
  reopened.click();
  assert.equal(attempts(), 1);
  assert.equal(reopened.getAttribute("aria-busy"), "true");
  finish({ ok: true });
  await tick();
  toast.frame();
  assert.equal(toast.host.hidden, true);
  assert.equal(reopened.getAttribute("aria-pressed"), "true");
  assert.equal(reopened.getAttribute("aria-busy"), "false");
  assert.equal(reopened.querySelector("[data-like-count]").textContent, "3");
  dom.window.close();
});

void test("重新进入瞬间页后，已赞按钮仍可触发重复提示且不重新提交", () => {
  const { dom, window, toast, button, attempts } = momentFixture(true);
  assert.equal(button.disabled, false);
  assert.equal(button.getAttribute("aria-pressed"), "true");
  assert.equal(button.querySelector("[data-like-label]").textContent, "已赞");
  button.focus();
  for (let i = 0; i < 2; i++) {
    button.querySelector("[data-like-label]").click();
    toast.frame();
    assert.equal(toast.host.hidden, false);
    assert.equal(toast.message.textContent, "你已经点过赞了");
    assert.equal(window.document.activeElement, button);
    toast.advance(3650);
    assert.equal(toast.host.hidden, true);
  }
  assert.equal(attempts(), 0);
  assert.equal(button.querySelector("[data-like-count]").textContent, "2");
  dom.window.close();
});
