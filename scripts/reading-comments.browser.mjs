import assert from "node:assert/strict";
import { test } from "node:test";

import { chromium, webkit } from "playwright";

// Use a public blog card with comments enabled and an anonymously editable composer.
const [, , plugin, listUrl, emptyUrl, articleUrl, messageUrl] = process.argv;
if (
  !["official", "next"].includes(plugin) ||
  !listUrl ||
  !emptyUrl ||
  !articleUrl ||
  (plugin === "next" && !messageUrl)
)
  throw new Error(
    "Usage: node scripts/reading-comments.browser.mjs <official|next> <blog-url> <empty-article-url> <commented-article-url> [message-url]",
  );
const engine = process.env.MOCHI_BROWSER || "chromium";
assert.ok(["chromium", "webkit"].includes(engine));
const browser = await (engine === "webkit" ? webkit : chromium).launch({
  channel: engine === "chromium" ? process.env.MOCHI_BROWSER_CHANNEL : undefined,
  ignoreDefaultArgs: engine === "chromium" ? ["--disable-back-forward-cache"] : undefined,
});

async function openPage(t, options) {
  const context = await browser.newContext(options);
  t.after(() => context.close());
  const counters = [];
  await context.exposeFunction("recordCounter", (counter) => counters.push(counter));
  await context.addInitScript(() => {
    const fetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (url.pathname !== "/apis/api.halo.run/v1alpha1/trackers/counter")
        return fetch(input, init);
      await window.recordCounter(JSON.parse(init.body));
      return new Response(null, { status: 204 });
    };
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const documents = [];
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame())
      documents.push(request.url());
  });
  return { page, documents, counters };
}

const ready = (page) => page.locator("html.swup-enabled:not(.is-changing)").waitFor();
const sitePath = (url) => new URL(url).pathname + new URL(url).search;

const card = (page, url) =>
  page.locator(`[data-reading-list] a[href="${sitePath(url)}"]:visible`).first();
const next = (page) => page.locator(".post-navigation a[rel=next]:visible").first();
const name = (page) => page.locator(".post-page").getAttribute("data-reader-post");
const signature = async (page, url) => ["posts", await name(page), sitePath(url)];
const recorded = (counters) => counters.map(({ plural, name, url }) => [plural, name, url]);
const value = (editor) => editor.evaluate((field) => field.value ?? field.textContent);
async function articleReady(page, url) {
  await page.waitForFunction((url) => {
    const path = document.querySelector(".post-page")?.dataset.readerPath;
    return path && new URL(path, location.href).href === url;
  }, url);
  await ready(page);
}
async function enter(page, url) {
  await card(page, url).click();
  await page.waitForURL(url);
  await articleReady(page, url);
}
async function pane(page, expected) {
  const subject = await name(page);
  const params = new URLSearchParams({
    group: "content.halo.run",
    kind: "Post",
    name: subject,
    version: "v1alpha1",
  });
  const res = await page.request.get(
    new URL("/apis/api.halo.run/v1alpha1/comments?" + params, listUrl).href,
  );
  assert.ok(res.ok());
  const { items, total } = await res.json();
  if (expected === "empty") assert.equal(total, 0);
  else assert.ok(total > 0, "Fixture needs a visible comment");
  const comments = page.locator("#comments");
  await comments.scrollIntoViewIfNeeded();
  const editors = comments.locator('[contenteditable="true"]:visible, textarea:visible');
  await editors.first().waitFor();
  assert.equal(await editors.count(), 1);
  const widget = comments.locator("comment-widget");
  assert.equal(await widget.count(), 1);
  assert.deepEqual(
    await widget.evaluate((el) =>
      ["group", "kind", "name"].map((k) => el[k] || el.getAttribute(k)),
    ),
    ["content.halo.run", "Post", subject],
  );
  if (total) {
    const text = await page.evaluate(
      (html) => new DOMParser().parseFromString(html, "text/html").body.textContent.trim(),
      items[0].spec.content,
    );
    assert.ok(text);
    await comments.getByText(text, { exact: true }).first().waitFor();
  } else {
    await comments.getByText(/^(暂无评论|还没有评论|No comments(?: yet)?)[。.!]?$/i).waitFor();
  }
  return editors.first();
}
async function checkBack(page, url, focus, top) {
  await page.goBack({ waitUntil: "commit" });
  await page.waitForURL(url);
  await ready(page);
  await page.waitForFunction(
    ({ focus, top }) => document.activeElement?.matches(focus) && Math.abs(scrollY - top) <= 2,
    { focus, top },
  );
}
async function readParagraph(page, offset) {
  return page.locator("#article-content").evaluate((el, offset) => {
    window.scrollTo({
      top: scrollY + el.getBoundingClientRect().top + offset,
      behavior: "instant",
    });
    return scrollY;
  }, offset);
}
async function nextFromParagraph(page) {
  const link = next(page),
    url = await link.evaluate((link) => link.href);
  await link.evaluate((link) => link.focus({ preventScroll: true }));
  await page.keyboard.press("Enter");
  await page.waitForURL(url);
  await articleReady(page, url);
  return url;
}
await test(`${plugin} 博客进入零评论文章，首次滚动即有空状态和唯一编辑器，直达与刷新由插件启动`, async (t) => {
  const { page, documents, counters } = await openPage(t);
  await page.goto(listUrl);
  await ready(page);
  await enter(page, emptyUrl);
  const expected = await signature(page, emptyUrl);
  let editor = await pane(page, "empty");
  await editor.click();
  await editor.pressSequentially("Mochi");
  assert.equal(await value(editor), "Mochi");
  await editor.press("ControlOrMeta+a");
  await editor.press("Backspace");
  assert.equal(await value(editor), "");
  await page.goBack({ waitUntil: "commit" });
  await page.waitForURL(listUrl);
  await page.waitForFunction((url) => document.activeElement?.href === url, emptyUrl);
  await enter(page, emptyUrl);
  await pane(page, "empty");
  assert.deepEqual(documents, [listUrl]);
  await page.goto(emptyUrl);
  await pane(page, "empty");
  await page.reload();
  editor = await pane(page, "empty");
  assert.equal(await value(editor), "");
  assert.deepEqual(documents, [listUrl, emptyUrl, emptyUrl]);
  assert.deepEqual(recorded(counters), Array(4).fill(expected));
});
await test(`${plugin} 普通阅读走下一篇，两个真实评论主体和两次返回位置正确`, async (t) => {
  const { page, documents, counters } = await openPage(t);
  await page.goto(listUrl);
  await ready(page);
  const entry = card(page, articleUrl);
  await entry.scrollIntoViewIfNeeded();
  await entry.focus();
  const listTop = await page.evaluate(() => scrollY);
  await enter(page, articleUrl);
  const a = await signature(page, articleUrl);
  const top = await readParagraph(page, 160);
  const bUrl = await nextFromParagraph(page);
  const b = await signature(page, bUrl);
  assert.notEqual(a[1], b[1]);
  await pane(page, "populated");
  await checkBack(page, articleUrl, "#article-content", top);
  await pane(page, "populated");
  await checkBack(page, listUrl, `[data-reading-list] a[href="${sitePath(articleUrl)}"]`, listTop);
  assert.deepEqual(documents, [listUrl]);
  assert.deepEqual(recorded(counters), [a, b, a]);
  t.diagnostic(`列表 ${listTop}px，文章 ${top}px，正文与来源焦点均恢复`);
});
await test(`${plugin} 已挂载评论时的下一篇及其返回`, async (t) => {
  const { page, documents, counters } = await openPage(t);
  await page.goto(listUrl);
  await ready(page);
  await enter(page, articleUrl);
  const a = await signature(page, articleUrl);
  await pane(page, "populated");
  const top = await readParagraph(page, 210);
  const bUrl = await nextFromParagraph(page);
  const b = await signature(page, bUrl);
  assert.deepEqual(documents, [listUrl]);
  await checkBack(page, articleUrl, "#article-content", top);
  await pane(page, "populated");
  assert.deepEqual(recorded(counters), [a, b, a]);
  t.diagnostic(
    `已显示评论后，下一篇局部打开；返回至 ${top}px，文档请求 ${documents.map(sitePath).join(" → ")}`,
  );
});
if (plugin === "official") {
  await test("官方评论在触屏上的正文及访客字段至少为 16px", async (t) => {
    const { page } = await openPage(t, { viewport: { width: 390, height: 844 }, hasTouch: true });
    await page.goto(listUrl);
    await ready(page);
    await enter(page, emptyUrl);
    const editor = await pane(page, "empty");
    const fields = page.locator(
      "#comments :is([contenteditable=true], input:not([type=checkbox])):visible",
    );
    const sizes = await fields.evaluateAll((els) =>
      els.map((el) => parseFloat(getComputedStyle(el).fontSize)),
    );
    assert.ok(sizes.length >= 2 && sizes.every((px) => px >= 16), sizes.join(", "));
    await editor.click();
    await editor.pressSequentially("Test");
    assert.equal(await value(editor), "Test");
  });
  await test("两篇文章分别续写草稿，后退和前进各移动一个条目", async (t) => {
    const { page, documents, counters } = await openPage(t, {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    const dialogs = [];
    page.on("dialog", async (dialog) => {
      dialogs.push(dialog.type());
      await dialog.dismiss();
    });
    await page.goto(listUrl);
    await ready(page);
    await enter(page, articleUrl);
    const a = await signature(page, articleUrl);
    const editor = await pane(page, "populated");
    await editor.click();
    await editor.pressSequentially("Draft A");
    const key = () => page.evaluate(() => navigation.currentEntry.key);
    const entryA = await key();
    const target = await nextFromParagraph(page);
    const b = await signature(page, target);
    const other = await pane(page, "populated");
    assert.equal(await value(other), "");
    await other.click();
    await other.pressSequentially("Draft B");
    const entryB = await key();
    const length = await page.evaluate(() => history.length);

    await page.evaluate(() => history.back());
    await articleReady(page, articleUrl);
    assert.equal(await key(), entryA);
    assert.equal(await value(await pane(page, "populated")), "Draft A");
    await editor.click();
    await editor.press("End");
    await editor.pressSequentially(" continued");
    await page.evaluate(() => history.forward());
    await articleReady(page, target);
    assert.equal(await key(), entryB);
    assert.equal(await value(await pane(page, "populated")), "Draft B");
    await page.evaluate(() => history.back());
    await articleReady(page, articleUrl);
    assert.equal(await value(await pane(page, "populated")), "Draft A continued");
    await page.evaluate(() => history.back());
    await page.waitForURL(listUrl);
    await ready(page);
    assert.equal(await page.evaluate(() => history.length), length);
    assert.deepEqual(documents, [listUrl]);
    assert.deepEqual(dialogs, []);
    assert.deepEqual(recorded(counters), [a, b, a, b, a]);
  });
  await test("取消整页离开可继续编辑，清空后重访为空", async (t) => {
    const { page } = await openPage(t);
    await page.goto(listUrl);
    await ready(page);
    await enter(page, articleUrl);
    const editor = await pane(page, "populated");
    await editor.click();
    await editor.pressSequentially("Native draft");
    const original = await editor.elementHandle();
    const cancelled = page.waitForEvent("dialog").then(async (dialog) => {
      assert.equal(dialog.type(), "beforeunload");
      await dialog.dismiss();
    });
    await page.evaluate(() => {
      setTimeout(() => location.reload(), 0);
    });
    await cancelled;
    assert.equal(await original.evaluate((el) => el.isConnected), true);
    await editor.press("End");
    await editor.pressSequentially("!");
    assert.equal(await value(editor), "Native draft!");
    await editor.press("ControlOrMeta+a");
    await editor.press("Backspace");
    assert.equal(await value(editor), "");
    await page.evaluate(() => history.back());
    await page.waitForURL(listUrl);
    await ready(page);
    await enter(page, articleUrl);
    assert.equal(await value(await pane(page, "populated")), "");
  });
  await test("相邻文章需要整页脚本时，取消可继续编辑，确认后返回原草稿", async (t) => {
    const { page } = await openPage(t);
    await page.goto(listUrl);
    await ready(page);
    await enter(page, articleUrl);
    const editor = await pane(page, "populated");
    await editor.click();
    await editor.pressSequentially("Keep");
    const original = await editor.elementHandle();
    const source = await page.evaluate(() => navigation.currentEntry.key);
    const target = await next(page).evaluate((el) => el.href);
    await page.route(target, async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace(
        /(<[^>]+id="article-content"[^>]*>)/,
        "$1<script>window.nativeArticle = true;</script>",
      );
      await route.fulfill({ response, body });
    });
    async function follow(leave) {
      const decision = page.waitForEvent("dialog").then(async (dialog) => {
        assert.equal(dialog.type(), "beforeunload");
        if (leave) await dialog.accept();
        else await dialog.dismiss();
      });
      await next(page).click({ noWaitAfter: true });
      await decision;
    }
    await follow(false);
    await page.waitForFunction((key) => navigation.currentEntry.key === key, source);
    assert.equal(await original.evaluate((el) => el.isConnected), true);
    await editor.click();
    await editor.press("End");
    await editor.pressSequentially("!");
    assert.equal(await value(editor), "Keep!");
    await page.evaluate(() => history.back());
    await page.waitForURL(listUrl);
    await ready(page);
    await enter(page, articleUrl);
    assert.equal(await value(await pane(page, "populated")), "Keep!");

    await follow(true);
    await page.waitForFunction(() => window.nativeArticle === true);
    assert.equal(page.url(), target);
    await page.goBack({ waitUntil: "commit" });
    await articleReady(page, articleUrl);
    assert.equal(await value(await pane(page, "populated")), "Keep!");
  });
  await test("本地存储不可写时整页进入文章，插件可保护未保存的评论", async (t) => {
    const { page, documents } = await openPage(t);
    await page.addInitScript(() => {
      const writeSession = sessionStorage.setItem.bind(sessionStorage);
      Storage.prototype.setItem = function (...args) {
        if (this === localStorage) throw new DOMException("Quota exceeded", "QuotaExceededError");
        return writeSession(...args);
      };
    });
    await page.goto(listUrl);
    await ready(page);
    await card(page, articleUrl).click();
    await page.waitForURL(articleUrl);
    const editor = await pane(page, "populated");
    await editor.click();
    await editor.pressSequentially("Unsaved");
    const cancelled = page.waitForEvent("dialog").then(async (dialog) => {
      assert.equal(dialog.type(), "beforeunload");
      await dialog.dismiss();
    });
    await page.evaluate(() => history.back());
    await cancelled;
    assert.equal(page.url(), articleUrl);
    assert.equal(await value(editor), "Unsaved");
    assert.deepEqual(documents, [listUrl, articleUrl]);
  });
  for (const leave of ["后退", "改选另一篇"]) {
    await test(`官方模块尚未就绪时${leave}，取消的文章不初始化，重访只初始化一次`, async (t) => {
      const { page, documents, counters } = await openPage(t);
      const gate = Promise.withResolvers();
      // Isolate this article's import from the preload that Halo also adds to the blog.
      await page.route(emptyUrl, async (route) => {
        const response = await route.fetch();
        await route.fulfill({
          response,
          body: (await response.text()).replaceAll(
            "comment-widget.js?version=",
            "comment-widget.js?mochi-slow&version=",
          ),
        });
      });
      await page.route("**/comment-widget.js?mochi-slow&*", async (route) => {
        await gate.promise;
        const url = new URL(route.request().url());
        url.searchParams.delete("mochi-slow");
        await route.fulfill({
          contentType: "text/javascript",
          body: `import {init as officialInit} from ${JSON.stringify(url.href)};
         export function init(selector,subject){window.calls.push(subject.name); officialInit(selector,subject);}`,
        });
      });
      await page.goto(listUrl);
      await ready(page);
      await page.evaluate(() => {
        window.calls = [];
      });
      const shown = [];
      try {
        await Promise.all([
          page.waitForRequest("**/comment-widget.js?mochi-slow&*"),
          card(page, emptyUrl).click(),
        ]);
        if (leave === "后退") {
          await page.evaluate(() => history.back());
          await page.waitForURL(listUrl);
          await ready(page);
        } else {
          await enter(page, articleUrl);
          shown.push(await signature(page, articleUrl));
        }
      } finally {
        gate.resolve();
      }
      if (leave === "后退") await enter(page, emptyUrl);
      else {
        await page.goBack({ waitUntil: "commit" });
        await articleReady(page, emptyUrl);
      }
      await pane(page, "empty");
      const expected = await signature(page, emptyUrl);
      assert.deepEqual(await page.evaluate(() => window.calls), [expected[1]]);
      assert.deepEqual(recorded(counters), [...shown, expected]);
      assert.deepEqual(documents, [listUrl]);
    });
  }
}

if (plugin === "next") {
  for (const reload of [false, true]) {
    await test(`${reload ? "刷新" : "直达"}留言后可局部访问友链并返回，按实际展示次数统计`, async (t) => {
      const { page, documents, counters } = await openPage(t);
      await page.goto(messageUrl);
      await ready(page);
      if (reload) await page.reload();
      await ready(page);
      const subject = await page
        .locator("[data-message-page][data-reading-message]")
        .getAttribute("data-reading-message");
      const friend = page.locator('#site-footer a[data-reading-entry="links"]').first();
      const target = await friend.evaluate((link) => link.href);
      await friend.click();
      await page.locator(".links-page[data-reading-links]").waitFor();
      await ready(page);
      assert.equal(page.url(), target);
      await page.goBack({ waitUntil: "commit" });
      await page.locator("[data-message-page][data-reading-message]").waitFor();
      await ready(page);
      await page.waitForFunction(() => document.activeElement?.dataset.readingEntry === "links");
      assert.equal(page.url(), messageUrl);
      assert.deepEqual(documents, reload ? [messageUrl, messageUrl] : [messageUrl]);
      assert.deepEqual(
        counters.map(({ plural, name, url }) => [plural, name, url]),
        Array(reload ? 3 : 2).fill(["singlepages", subject, sitePath(messageUrl)]),
      );
    });
  }
}

await browser.close();
