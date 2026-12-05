import assert from "node:assert/strict";
import { test } from "node:test";

import { chromium, webkit } from "playwright";

const [, , archiveUrl] = process.argv;
if (!archiveUrl) throw new Error("Usage: node scripts/reading-history.browser.mjs <archive-url>");
const engine = process.env.MOCHI_BROWSER ?? "chromium";
assert.ok(["chromium", "webkit"].includes(engine));
const browser =
  engine === "webkit"
    ? await webkit.launch()
    : await chromium.launch({
        channel: process.env.MOCHI_BROWSER_CHANNEL,
        ignoreDefaultArgs: ["--disable-back-forward-cache"],
      });

async function openArchive(t) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  t.after(() => context.close());
  await context.addInitScript(() => {
    // Real history and BFCache, with only the selected background request failing.
    const fetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
      if (path === "/apis/api.halo.run/v1alpha1/trackers/counter") {
        window.testCounters.push(JSON.parse(init.body));
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      if (path === window.failOnce) {
        delete window.failOnce;
        sessionStorage.setItem("testFailedRequest", path);
        return Promise.reject(new TypeError("Simulated network failure"));
      }
      return fetch(input, init);
    };
    window.testCounters = [];
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) sessionStorage.setItem("testRestoredDocument", location.pathname);
    });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(archiveUrl);
  await ready(page);
  const urls = await page
    .locator("#site-navigation")
    .evaluate((nav) =>
      Object.fromEntries(
        ["Blog", "Categories", "Tags", "Message"].map((key) => [
          key,
          new URL(nav.dataset["reading" + key], document.baseURI).href,
        ]),
      ),
    );
  return { page, urls };
}
function ready(page) {
  return page.waitForSelector("html.swup-enabled:not(.is-changing)");
}
async function menu(page, url) {
  const links = page.locator("#site-navigation a[data-reading-navigation]");
  const index = await links.evaluateAll(
    (items, url) => items.findIndex((item) => item.href === url),
    url,
  );
  assert.notEqual(index, -1, `Missing eligible menu link for ${url}`);
  // Some configured menu items live in a collapsed submenu.
  const link = links.nth(index);
  await link.evaluate((el) => {
    for (let parent = el.parentElement; parent; parent = parent.parentElement) {
      if (parent instanceof HTMLDetailsElement) parent.open = true;
    }
  });
  await link.click();
}
async function expectPage(page, url, selector) {
  await page.waitForFunction(
    ({ url, selector }) => location.href === url && !!document.querySelector(selector),
    { url, selector },
  );
  await ready(page);
}
const archives = '[data-reading-list="archives"]';

await test("当前页菜单和回顶按钮按系统及主题动效偏好回顶", async (t) => {
  const { page, urls } = await openArchive(t);
  await page.goto(urls.Blog);
  await ready(page);
  const historyLength = await page.evaluate(() => {
    window.blogContent = document.querySelector("#main-content");
    const scroll = window.scrollTo.bind(window);
    window.scrollTo = (...args) => {
      if (args[0]?.top === 0) window.topBehavior = args[0].behavior;
      scroll(...args);
    };
    return history.length;
  });
  const button = page.locator("[data-back-top]");
  for (const mode of ["full", "theme", "system"]) {
    await page.emulateMedia({ reducedMotion: mode === "system" ? "reduce" : "no-preference" });
    await page.evaluate((mode) => {
      document.documentElement.dataset.motion = mode === "theme" ? "reduced" : "full";
    }, mode);
    for (const entry of ["menu", "button"]) {
      await page.evaluate(() => {
        window.topBehavior = null;
        window.scrollTo({ top: 850, behavior: "instant" });
      });
      if (entry === "menu") await menu(page, urls.Blog);
      else await button.click();
      await page.waitForFunction(() => window.topBehavior && scrollY === 0);
      assert.deepEqual(
        await page.evaluate(() => [
          window.topBehavior,
          document.querySelector("#main-content") === window.blogContent,
          history.length,
          location.href,
        ]),
        [mode === "full" ? "smooth" : "instant", true, historyLength, urls.Blog],
        `${mode} / ${entry}`,
      );
    }
  }
});

await test("返回归档的局部请求失败后，原生加载归档并保留前一条历史", async (t) => {
  const { page, urls } = await openArchive(t);
  await page.goto(urls.Tags);
  await page.goto(archiveUrl);
  await ready(page);
  const title = await page.title();
  const origin = await page.evaluate(() => performance.timeOrigin);
  await menu(page, urls.Categories);
  await expectPage(page, urls.Categories, ".category-card");
  assert.equal(await page.evaluate(() => performance.timeOrigin), origin);
  await page.evaluate((path) => {
    window.failOnce = path;
    history.back();
  }, new URL(archiveUrl).pathname);
  await expectPage(page, archiveUrl, archives);
  assert.equal(await page.title(), title);
  assert.notEqual(await page.evaluate(() => performance.timeOrigin), origin);
  assert.equal(
    await page.evaluate(() => sessionStorage.getItem("testFailedRequest")),
    new URL(archiveUrl).pathname,
  );
  await page.evaluate(() => history.back());
  await expectPage(page, urls.Tags, ".all-tags");
});

await test("局部请求失败交还浏览器后，恢复的文档可再次局部导航和后退", async (t) => {
  const { page, urls } = await openArchive(t);
  await page.goto(urls.Blog);
  await ready(page);
  const title = await page.title();
  await page.evaluate((path) => {
    window.failOnce = path;
  }, new URL(urls.Categories).pathname);
  await menu(page, urls.Categories);
  await expectPage(page, urls.Categories, ".category-card");
  assert.equal(
    await page.evaluate(() => sessionStorage.getItem("testFailedRequest")),
    new URL(urls.Categories).pathname,
  );
  await page.evaluate(() => history.back());
  await expectPage(page, urls.Blog, '[data-reading-list="blog"]');
  // A theme may reload a restored document to reinitialize Swup.
  const restored = await page.evaluate(() => sessionStorage.getItem("testRestoredDocument"));
  if (engine === "chromium")
    assert.equal(restored, new URL(urls.Blog).pathname, "BFCache must be exercised");
  t.diagnostic(`浏览器恢复来源文档的方式：${restored ? "BFCache" : "重新加载"}`);
  const origin = await page.evaluate(() => performance.timeOrigin);
  await menu(page, urls.Tags);
  await expectPage(page, urls.Tags, ".all-tags");
  assert.equal(await page.evaluate(() => performance.timeOrigin), origin);
  await page.evaluate(() => history.back());
  await expectPage(page, urls.Blog, '[data-reading-list="blog"]');
  assert.equal(await page.title(), title);
  assert.equal(await page.evaluate(() => performance.timeOrigin), origin);
});

await test("等待留言样式时后退，归档保留正文、视口和入口，取消的访问不计数", async (t) => {
  const { page, urls } = await openArchive(t);
  const title = await page.title();
  const css = /\/page_message-[^/]+\.css(?:\?.*)?$/;
  const pending = Promise.withResolvers();
  const release = Promise.withResolvers();
  await page.route(css, async (route) => {
    pending.resolve();
    await release.promise;
    await route.continue().catch(() => {});
  });
  await page.evaluate(() => {
    window.scrollTo({ top: 340, behavior: "instant" });
    document.addEventListener(
      "click",
      () => {
        window.departureTop = scrollY;
      },
      { capture: true, once: true },
    );
    window.sawMessage = false;
    window.sawMessageView = false;
    new MutationObserver((records) => {
      if (
        records.some((record) =>
          [...record.addedNodes].some(
            (node) =>
              node instanceof Element &&
              (node.matches("[data-reading-message]") ||
                node.querySelector("[data-reading-message]")),
          ),
        )
      )
        window.sawMessage = true;
    }).observe(document.body, { childList: true, subtree: true });
    document.addEventListener("swup:page:view", (event) => {
      if (
        event.detail.visit.to.url ===
        document.querySelector("#site-navigation").dataset.readingMessage
      )
        window.sawMessageView = true;
    });
    document.addEventListener("swup:visit:end", (event) => {
      if (
        event.detail.visit.history.popstate &&
        document.querySelector('[data-reading-list="archives"]')
      )
        window.archiveVisitEnded = true;
    });
  });
  const origin = await page.evaluate(() => performance.timeOrigin);
  try {
    // Do not give an incorrectly queued visit time to hide the stale body again.
    await page.route(archiveUrl, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 450));
      await route.continue().catch(() => {});
    });
    await Promise.all([
      page.waitForRequest((request) => css.test(request.url())),
      menu(page, urls.Message),
    ]);
    await pending.promise;
    await page.evaluate(() => history.back());
    await page.waitForURL(archiveUrl);
  } finally {
    release.resolve();
  }
  await expectPage(page, archiveUrl, archives);
  await page.waitForFunction(() => window.archiveVisitEnded);
  await page.waitForFunction(() =>
    document.activeElement?.matches(
      "#site-navigation a, #site-navigation summary, [data-open-menu]",
    ),
  );
  const result = await page.evaluate(() => ({
    sawMessage: window.sawMessage,
    messageView: window.sawMessageView,
    counters: window.testCounters,
    top: scrollY,
    origin: performance.timeOrigin,
  }));
  const top = await page.evaluate(() => window.departureTop);
  assert.ok(top > 0, "The reader must have left the archive below the top");
  assert.deepEqual(result, { sawMessage: false, messageView: false, counters: [], top, origin });
  assert.equal(await page.title(), title);
});

await test("样式仍在请求时再次前进，展示留言前等待同一份样式", async (t) => {
  const { page, urls } = await openArchive(t);
  const release = Promise.withResolvers();
  const css = /\/page_message-[^/]+\.css(?:\?.*)?$/;
  let requests = 0;
  await page.route(css, async (route) => {
    requests++;
    await release.promise;
    await route.continue().catch(() => {});
  });
  try {
    await Promise.all([page.waitForRequest(css), menu(page, urls.Message)]);
    await page.evaluate(() => {
      document.addEventListener(
        "swup:page:view",
        () => {
          window.returnedToArchive = true;
        },
        { once: true },
      );
      history.back();
    });
    await page.waitForFunction(() => window.returnedToArchive);
    await expectPage(page, archiveUrl, archives);
    await page.evaluate(() => {
      // Give the second response time to mount if it incorrectly skips the pending sheet.
      document.addEventListener(
        "swup:page:load",
        () => {
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              window.messageResponseReceived = true;
            }),
          );
        },
        { once: true },
      );
      history.forward();
    });
    await page.waitForFunction(() => window.messageResponseReceived);
    assert.equal(page.url(), urls.Message);
    assert.equal(await page.locator(archives).count(), 1);
    assert.deepEqual(await page.evaluate(() => window.testCounters), []);
  } finally {
    release.resolve();
  }
  await expectPage(page, urls.Message, "[data-message-page][data-reading-message]");
  assert.equal(requests, 1);
  assert.equal(
    await page
      .locator('link[rel="stylesheet"][href*="page_message-"]')
      .evaluate((link) => !!link.sheet),
    true,
  );
});

await browser.close();
