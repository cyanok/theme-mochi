import assert from "node:assert/strict";

import { chromium, webkit } from "playwright";

// Supply an eligible public article with a previewable inline image, a footnote, a neighbour and enabled comments.
// Its archive must list the article and the theme's desktop quick menu must be enabled.
// An optional personal homepage must have recent posts and include the article in its calendar.
// Supply a gallery URL to verify the homepage's plugin round trip in the same document.
// Set MOCHI_LINKS_URL to verify the footer and application-dialog round trip on an enabled Links site.
// Set MOCHI_MESSAGE_URL for a public wall with existing comments and replies available.
const [, , articleUrl, archiveUrl, homeUrl, galleryUrl] = process.argv;
const friendUrl = process.env.MOCHI_LINKS_URL;
const messageUrl = process.env.MOCHI_MESSAGE_URL;
if (!articleUrl || !archiveUrl || ((galleryUrl || friendUrl || messageUrl) && !homeUrl))
  throw new Error(
    "Usage: pnpm test:reading-browser <article-url> <archive-url> [home-url] [gallery-url]",
  );
const engine = process.env.MOCHI_BROWSER || "chromium";
assert.ok(["chromium", "webkit"].includes(engine));
const browser = await (engine === "webkit" ? webkit : chromium).launch({
  channel: engine === "chromium" ? process.env.MOCHI_BROWSER_CHANNEL : undefined,
});
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  if (engine === "chromium") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"], {
      origin: new URL(articleUrl).origin,
    });
  }
  await context.addInitScript((engine) => {
    localStorage.setItem("haloTracker.disabled", "true");
    // Playwright WebKit does not expose clipboard-read permission.
    if (engine === "webkit")
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text) => {
            window.copiedUrl = text;
          },
        },
      });
  }, engine);
  const page = await context.newPage();
  const ready = () =>
    page.waitForFunction(
      () =>
        document.documentElement.classList.contains("swup-enabled") &&
        !document.documentElement.classList.contains("is-changing"),
    );
  async function suspendRequests(url, target = page) {
    const { promise, resolve } = Promise.withResolvers();
    const hold = async (route) => {
      await promise;
      // Back can abort the in-flight request before the gate reopens.
      await route.continue().catch(() => {});
    };
    await target.route(url, hold);
    return async () => {
      resolve();
      await target.unroute(url, hold);
    };
  }
  const post = page.locator(".post-page[data-reader-post]");
  const menuItem = (name) => page.locator('[data-quick-action="' + name + '"]');
  const openMenu = () => page.locator("#main-content h1").first().click({ button: "right" });
  const assertCopy = async () => {
    await menuItem("copy").click();
    await page.waitForFunction(
      async (engine) =>
        (engine === "chromium" ? await navigator.clipboard.readText() : window.copiedUrl) ===
        location.href,
      engine,
    );
  };

  await page.goto(articleUrl);
  await ready();
  const id = await post.getAttribute("data-reader-post");
  const title = await page.title();
  await openMenu();
  assert.equal(await menuItem("comments").isVisible(), true);
  await assertCopy();
  async function assertFootnoteArrival() {
    await page.waitForFunction(() => {
      const target = document.activeElement;
      return (
        target?.hasAttribute("data-prose-footnote") &&
        getComputedStyle(target).animationName === "footnote-arrival"
      );
    });
    await page.waitForFunction(
      () => getComputedStyle(document.activeElement).outlineColor === "rgba(0, 0, 0, 0)",
    );
  }
  for (const selector of [
    '#article-content a[href^="#"][data-footnote-ref], #article-content sup a[href^="#"]',
    ".skip-link",
  ]) {
    await page.goto(articleUrl);
    await ready();
    await page.evaluate(() => {
      window.sameReadingDocument = true;
    });
    await page.locator(selector).first().press("Enter");
    if (selector !== ".skip-link") await assertFootnoteArrival();
    const anchorUrl = page.url();
    assert.ok(new URL(anchorUrl).hash);
    const neighbors = page.locator("a.neighbor[data-reading-link]:visible");
    const neighbor =
      selector === ".skip-link"
        ? neighbors.first()
        : page.locator("#article-content + .post-navigation a.neighbor:visible").first();
    const nextUrl = await neighbor.evaluate((link) => link.href);
    await neighbor.click();
    await page.waitForFunction(
      (old) =>
        document.querySelector("[data-reader-post]")?.dataset.readerPost !== old &&
        !!document.querySelector("[data-reader-post]"),
      id,
    );
    await ready();
    assert.equal(await page.evaluate(() => window.sameReadingDocument), true);
    const nextTitle = await page.title();
    const nextId = await post.getAttribute("data-reader-post");
    await page.goBack();
    await page.waitForFunction(
      ({ id, title, anchorUrl }) =>
        location.href === anchorUrl &&
        document.title === title &&
        document.querySelector("[data-reader-post]")?.dataset.readerPost === id,
      { id, title, anchorUrl },
    );
    if (selector === ".skip-link") {
      await page.waitForFunction(() => document.activeElement?.id === "main-content");
    } else {
      await page.waitForFunction((url) => {
        const note = document.getElementById(decodeURIComponent(location.hash.slice(1)));
        const active = document.activeElement;
        return (
          note &&
          getComputedStyle(note).animationName === "none" &&
          active?.matches("#article-content + .post-navigation a.neighbor") &&
          active.href === url
        );
      }, nextUrl);
    }
    assert.equal(await page.evaluate(() => window.sameReadingDocument), true);
    if (selector !== ".skip-link") {
      assert.equal(
        await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle),
        "none",
      );
      await page.keyboard.press("Tab");
      await page.waitForFunction(
        () =>
          document.activeElement?.matches("a:focus-visible, button:focus-visible") &&
          !document.activeElement.hasAttribute("data-reading-return-focus") &&
          getComputedStyle(document.activeElement).outlineStyle !== "none",
      );
    }
    await page.goForward();
    await page.waitForFunction(
      ({ nextUrl, nextTitle, nextId }) =>
        location.href === nextUrl &&
        document.title === nextTitle &&
        document.querySelector("[data-reader-post]")?.dataset.readerPost === nextId,
      { nextUrl, nextTitle, nextId },
    );
  }
  // With a cold response Swup has pushed B, but A is still rendered. A
  // viewport change during that interval must not overwrite A's departure.
  await page.goto(articleUrl);
  await ready();
  const coldLink = page.locator("#article-content + .post-navigation a.neighbor:visible").first();
  const coldUrl = await coldLink.evaluate((link) => link.href);
  await coldLink.evaluate((link) => link.scrollIntoView({ block: "center", behavior: "instant" }));
  const departure = await page.evaluate(() => scrollY);
  assert.ok(departure > 0);
  const releaseResponse = await suspendRequests(coldUrl);
  try {
    await Promise.all([page.waitForRequest(coldUrl), coldLink.click()]);
    await page.waitForURL(coldUrl, { waitUntil: "commit" });
    await page.evaluate(() => {
      window.scrollTo({ top: 0, behavior: "instant" });
      document.addEventListener("swup:visit:end", () => (window.coldReturnFinished = true), {
        once: true,
      });
    });
    await page.goBack();
    await ready();
    assert.equal(page.url(), articleUrl);
    assert.ok(Math.abs((await page.evaluate(() => scrollY)) - departure) <= 2);
    // A history visit has no animation classes while its response is still pending.
    await page.waitForFunction(() => window.coldReturnFinished);
  } finally {
    await releaseResponse();
  }
  await page.goto(archiveUrl);
  await ready();
  await page.evaluate(() => {
    window.sameReadingDocument = true;
  });
  const articlePath = new URL(articleUrl).pathname;
  await page
    .locator('a[data-reading-link][href="' + articlePath + '"]')
    .first()
    .click();
  await page.waitForFunction(
    (id) => document.querySelector("[data-reader-post]")?.dataset.readerPost === id,
    id,
  );
  assert.equal(await page.evaluate(() => window.sameReadingDocument), true);
  // Browser Back can land on the archive before the first image finishes opening.
  const preview = page.locator("#article-content [data-image-preview]").first();
  await preview.click();
  await page.locator(".pswp--open").waitFor();
  await page.goBack();
  await page.waitForFunction(
    (url) =>
      !!document.querySelector("[data-reading-list]") &&
      !document.querySelector(".pswp") &&
      !document.documentElement.classList.contains("photo-lightbox-open") &&
      document.activeElement?.href === url,
    articleUrl,
  );
  await page.goForward();
  await page.waitForFunction(
    (id) => document.querySelector("[data-reader-post]")?.dataset.readerPost === id,
    id,
  );
  await ready();
  await preview.click();
  await page.locator(".pswp--open").waitFor();
  await page.waitForFunction(() => document.activeElement?.matches(".pswp"));
  await page.keyboard.press("Escape");
  await page.locator(".pswp").waitFor({ state: "detached" });
  assert.equal(await preview.evaluate((image) => image === document.activeElement), true);
  await openMenu();
  assert.equal(await menuItem("comments").isVisible(), true);
  await menuItem("comments").click();
  await page.waitForFunction(() => !!document.activeElement?.closest("#comments"));
  await page.goBack();
  await page.waitForFunction(() => !!document.querySelector("[data-reading-list]"));
  await ready();
  await openMenu();
  assert.equal(await menuItem("comments").isVisible(), false);
  await assertCopy();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("[data-open-menu]").click();
  const currentMenu = page
    .locator("#site-navigation a[data-reading-navigation]")
    .filter({ visible: true });
  const self = await currentMenu.evaluateAll((links) =>
    links.find((link) => link.href === location.href)?.getAttribute("href"),
  );
  assert.ok(self, "The archive must appear in the site menu");
  await page
    .locator("#site-navigation a[href=" + JSON.stringify(self) + "]")
    .first()
    .click();
  assert.equal(await page.locator("[data-open-menu]").getAttribute("aria-expanded"), "false");
  // A page with an embedded script requires a native load, even when reached
  // from a Swup session. Back must restore the source document and its entry.
  const requireNativeArticle = async (route) => {
    const response = await route.fetch();
    const html = await response.text();
    const body = html.replace(
      /(<div\b[^>]*\bid="article-content"[^>]*>)/,
      '$1<script type="application/json">{}</script>',
    );
    assert.notEqual(body, html);
    await route.fulfill({ response, body });
  };
  await page.goto(articleUrl);
  await ready();
  await page.locator("[data-open-menu]").click();
  await page
    .locator("#site-navigation a[href=" + JSON.stringify(self) + "]")
    .first()
    .click();
  await page.waitForSelector("[data-reading-list]");
  await ready();
  const archiveTitle = await page.title();
  await page.route(articleUrl, requireNativeArticle);
  await page
    .locator('a[data-reading-link][href="' + articlePath + '"]')
    .first()
    .click();
  await page.waitForFunction(
    (id) => document.querySelector("[data-reader-post]")?.dataset.readerPost === id,
    id,
  );
  await page.goBack();
  await page.waitForFunction(
    ({ archiveUrl, archiveTitle, articleUrl }) =>
      location.href === archiveUrl &&
      document.title === archiveTitle &&
      !!document.querySelector("[data-reading-list]") &&
      document.activeElement?.href === articleUrl,
    { archiveUrl, archiveTitle, articleUrl },
  );
  await page.goForward();
  await page.waitForFunction(
    (id) => document.querySelector("[data-reader-post]")?.dataset.readerPost === id,
    id,
  );
  await page.unroute(articleUrl, requireNativeArticle);
  // A second Back can arrive while the browser is rebuilding the intermediate
  // archive and its lazy reading module is still in flight.
  const releaseModule = await suspendRequests("**/reading-navigation-*.js");
  try {
    await page.goBack({ waitUntil: "commit" });
    await page.waitForSelector("[data-reading-list]");
    await page.goBack({ waitUntil: "commit" });
    await page.waitForFunction(
      ({ articleUrl, id, title }) =>
        location.href === articleUrl &&
        document.title === title &&
        document.querySelector("[data-reader-post]")?.dataset.readerPost === id,
      { articleUrl, id, title },
    );
  } finally {
    await releaseModule();
  }
  await ready();
  console.log(
    engine +
      " passed article history, image preview, native handoff, comment entry, clipboard and mobile menu",
  );

  // Final scroll positions alone miss a jump on the old page while the response is pending.
  const historyPage = await context.newPage();
  await historyPage.setViewportSize({ width: 1280, height: 720 });
  await historyPage.addInitScript(() => {
    window.navigation?.addEventListener("navigate", (event) => {
      const visual = window.visualHistoryVisit;
      if (!visual || event.navigationType !== "traverse") return;
      // Supply the browser signal to the real history traversal. Playwright
      // cannot drive the iPhone's native edge gesture or its snapshot.
      Object.defineProperty(event, "hasUAVisualTransition", { value: true });
      visual.seen = true;
      const intercept = event.intercept.bind(event);
      event.intercept = (options) => {
        visual.intercepted = true;
        intercept(options);
      };
    });
  });
  await historyPage.goto(new URL("/", archiveUrl).href);
  await historyPage.waitForSelector("html.swup-enabled");
  const historyLinks = historyPage.locator("#site-navigation a[data-reading-navigation]:visible");
  const categoryIndex = await historyLinks.evaluateAll((links) =>
    links.findIndex((link) => {
      const path = link.closest("nav").dataset.readingCategories;
      return link.href === new URL(path, document.baseURI).href;
    }),
  );
  if (categoryIndex >= 0) {
    const scrollToPosition = (top) =>
      historyPage.evaluate(async (top) => {
        window.scrollTo({ top, behavior: "instant" });
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return scrollY;
      }, top);
    const blog = { url: historyPage.url(), top: await scrollToPosition(740) };
    await historyLinks.nth(categoryIndex).click();
    await historyPage.waitForSelector(".category-card");
    const categories = { url: historyPage.url(), top: await scrollToPosition(270) };
    assert.ok(categories.top > 0 && blog.top - categories.top > 60);
    const historyMoves = [
      { method: "goBack", from: categories, to: blog },
      { method: "goForward", from: blog, to: categories },
    ];
    for (const { method, from, to } of historyMoves) {
      await historyPage.evaluate(() => {
        const outgoing = document.querySelector("#main-content");
        const frames = [];
        const sample = () => {
          frames.push({ outgoing: outgoing.isConnected, top: scrollY });
          frameId = requestAnimationFrame(sample);
        };
        let frameId = requestAnimationFrame(sample);
        window.historyFrames = frames;
        window.stopHistoryFrames = () => cancelAnimationFrame(frameId);
      });
      const release = await suspendRequests(to.url, historyPage);
      try {
        await Promise.all([
          historyPage.waitForRequest(to.url),
          historyPage[method]({ waitUntil: "commit" }),
        ]);
        await historyPage.evaluate(
          () =>
            new Promise((resolve) => {
              function sample(remaining) {
                if (remaining === 0) resolve();
                else requestAnimationFrame(() => sample(remaining - 1));
              }
              sample(10);
            }),
        );
      } finally {
        await release();
      }
      await historyPage.waitForFunction(() =>
        window.historyFrames.some((frame) => !frame.outgoing),
      );
      const frames = await historyPage.evaluate(() => {
        window.stopHistoryFrames();
        return window.historyFrames;
      });
      assert.equal(historyPage.url(), to.url);
      for (const frame of frames) {
        const expected = frame.outgoing ? from.top : to.top;
        assert.ok(
          Math.abs(frame.top - expected) <= 2,
          `${method} painted ${frame.outgoing ? from.url : to.url} at ${frame.top}, expected ${expected}`,
        );
      }
    }
    console.log(
      engine + " kept the outgoing and incoming scroll positions stable on history frames",
    );

    for (const { method, to } of historyMoves) {
      await historyPage.evaluate(() => {
        window.visualHistoryVisit = { seen: false, intercepted: false };
        document.addEventListener(
          "swup:page:view",
          () => (window.visualHistoryVisit.top = scrollY),
          { once: true },
        );
      });
      await historyPage[method]({ waitUntil: "commit" });
      await historyPage.waitForFunction(() => window.visualHistoryVisit?.top !== undefined);
      const result = await historyPage.evaluate(() => window.visualHistoryVisit);
      assert.equal(historyPage.url(), to.url);
      assert.equal(result.seen, true);
      assert.equal(result.intercepted, false);
      assert.ok(Math.abs(result.top - to.top) <= 2);
    }
    console.log(engine + " kept native scroll restoration for browser-driven history transitions");
  }
  await historyPage.close();

  if (homeUrl) {
    const entryPage = await context.newPage();
    await entryPage.goto(archiveUrl);
    await entryPage.waitForSelector("html.swup-enabled");
    const homeBrand = entryPage.locator("a.brand[data-reading-home-link][data-reading-navigation]");
    if (
      (await homeBrand.evaluateAll((links) => links.map((link) => link.href))).includes(homeUrl)
    ) {
      const origin = await entryPage.evaluate(() => performance.timeOrigin);
      await homeBrand.click();
      await entryPage.waitForSelector(".home-hero");
      assert.equal(await entryPage.evaluate(() => performance.timeOrigin), origin);
      await entryPage.goBack({ waitUntil: "commit" });
      await entryPage.waitForSelector(".home-hero", { state: "detached" });
      await entryPage.waitForFunction(() => document.activeElement?.matches("a.brand"));
      assert.equal(await entryPage.evaluate(() => performance.timeOrigin), origin);
      console.log(
        engine + " reached the configured homepage and restored its entry without reloading",
      );
    }
    await entryPage.close();
    const calendar = page.locator('[data-writing-card][data-state="complete"]');
    const recent = page.locator('[data-reading-entry="home-post"]').last();
    for (const coldCalendar of [false, true]) {
      const release = coldCalendar
        ? await suspendRequests("**/apis/api.content.halo.run/v1alpha1/posts?*")
        : undefined;
      let linkTop;
      try {
        await page.goto(homeUrl);
        await ready();
        if (!coldCalendar) await calendar.waitFor();
        await recent.evaluate((link) =>
          link.scrollIntoView({ block: "center", behavior: "instant" }),
        );
        linkTop = await recent.evaluate((link) => link.getBoundingClientRect().top);
        await recent.click();
        await page.waitForSelector("#article-content");
        await page.goBack();
        await recent.waitFor();
        await ready();
      } finally {
        await release?.();
      }
      await calendar.waitFor();
      const restoredTop = await recent.evaluate((link) => link.getBoundingClientRect().top);
      assert.ok(
        Math.abs(restoredTop - linkTop) <= 2,
        `Recent post moved from ${linkTop} to ${restoredTop}`,
      );
    }
    await page.goto(homeUrl);
    const cells = page.locator('button.writing-cell[data-level]:not([data-level="0"]):enabled');
    await cells.first().waitFor();
    const calendarLink = page
      .locator('a[data-reading-entry="home-writing"]')
      .filter({ visible: true });
    let period;
    for (const cell of await cells.all()) {
      await cell.click();
      const link = calendarLink.and(page.locator("a[href=" + JSON.stringify(articleUrl) + "]"));
      if (await link.count()) {
        period = await cell.getAttribute("data-writing-period");
        await link.click();
        break;
      }
      await page.locator("[data-writing-close]").click();
    }
    assert.ok(period, "The article must appear in the homepage writing calendar");
    await page.waitForFunction(
      (id) => document.querySelector("[data-reader-post]")?.dataset.readerPost === id,
      id,
    );
    const neighbor = page.locator("a.neighbor:visible").first();
    const nativeUrl = await neighbor.evaluate((link) => link.href);
    await page.route(nativeUrl, requireNativeArticle);
    await neighbor.click();
    await page.waitForFunction(
      (url) =>
        location.href === url &&
        !document.documentElement.classList.contains("swup-enabled") &&
        !!document.querySelector("#article-content script[type='application/json']"),
      nativeUrl,
    );
    await page.goBack();
    await page.waitForFunction(
      (id) => document.querySelector("[data-reader-post]")?.dataset.readerPost === id,
      id,
    );
    await ready();
    await page.goBack();
    const originalCell = page.locator('.writing-cell[data-writing-period="' + period + '"]');
    await page.waitForFunction(
      (home) =>
        location.href === home &&
        document.querySelector("[data-writing-card]")?.dataset.state === "complete",
      homeUrl,
    );
    await originalCell.click();
    assert.ok(await calendarLink.count());
    console.log(engine + " passed homepage calendar after two Back traversals");

    if (engine === "chromium") {
      const nativePage = await context.newPage();
      await nativePage.goto(homeUrl);
      await nativePage.waitForSelector("html.swup-enabled");
      const priorTop = 480;
      await nativePage.evaluate((y) => window.scrollTo(0, y), priorTop);
      await nativePage.goto(new URL("/photos", homeUrl).href);
      const releaseReading = await suspendRequests("**/reading-navigation-*.js", nativePage);
      let userTop;
      try {
        await nativePage.goBack({ waitUntil: "domcontentloaded" });
        await nativePage.waitForSelector(".home-hero");
        const savedTop = await nativePage.evaluate(() => {
          const key = window.navigation.currentEntry.key;
          return JSON.parse(sessionStorage.getItem("mochi.reading-positions"))[key]?.top;
        });
        assert.equal(savedTop, priorTop);
        await nativePage.waitForFunction((y) => scrollY === y, priorTop);
        assert.equal(await nativePage.locator("html.swup-enabled").count(), 0);
        await nativePage.mouse.move(600, 450);
        await nativePage.mouse.wheel(0, 120);
        await nativePage.waitForFunction((y) => scrollY > y, priorTop);
        userTop = await nativePage.evaluate(() => scrollY);
      } finally {
        await releaseReading();
      }
      await nativePage.waitForSelector("html.swup-enabled");
      assert.ok((await nativePage.evaluate(() => scrollY)) >= userTop);
      await nativePage.close();
      console.log(engine + " preserved the first wheel movement after native Back");
    }
  }
  if (friendUrl) {
    const mobile = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    await mobile.addInitScript(() => localStorage.setItem("haloTracker.disabled", "true"));
    try {
      const friends = await mobile.newPage();
      await friends.goto(homeUrl);
      const footer = friends.locator('#site-footer a[data-reading-entry="links"]').first();
      await footer.scrollIntoViewIfNeeded();
      const position = await friends.evaluate(() => {
        window.originalHeader = document.querySelector("[data-site-header]");
        return scrollY;
      });
      assert.ok(position > 0);
      await footer.tap();
      await friends.waitForURL(friendUrl);
      const trigger = friends.locator("[data-open-link-application]");
      const dialog = friends.locator("#link-application-dialog");
      await trigger.tap();
      await dialog.locator('input[name="displayName"]').fill("test draft");
      await dialog.locator("[data-close-link-application]").first().tap();
      await friends.waitForFunction(() =>
        document.activeElement?.hasAttribute("data-open-link-application"),
      );
      await trigger.tap();
      assert.equal(await dialog.locator('input[name="displayName"]').inputValue(), "test draft");
      await friends.goBack({ waitUntil: "commit" });
      await friends.waitForFunction(
        (y) =>
          scrollY === y &&
          document.activeElement?.matches('#site-footer a[data-reading-entry="links"]') &&
          !document.documentElement.classList.contains("link-dialog-open"),
        position,
      );
      await friends.goForward({ waitUntil: "commit" });
      await trigger.tap();
      assert.equal(await dialog.locator('input[name="displayName"]').inputValue(), "");
      await dialog.locator("[data-close-link-application]").first().tap();
      await friends.locator("a.brand[data-reading-navigation]").tap();
      await friends.waitForURL(homeUrl);
      await friends.locator("[data-reading-home]").waitFor();
      assert.equal(
        await friends.evaluate(
          () => window.originalHeader === document.querySelector("[data-site-header]"),
        ),
        true,
      );
      console.log(engine + " passed footer navigation, application remount and scroll unlock");
    } finally {
      await mobile.close();
    }
  }
  if (messageUrl) {
    const mobile = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    await mobile.addInitScript(() => {
      localStorage.setItem("haloTracker.disabled", "true");
      window.navigation?.addEventListener("navigate", (event) => {
        if (window.messageVisualHistory && event.navigationType === "traverse")
          Object.defineProperty(event, "hasUAVisualTransition", { value: true });
      });
      window.addEventListener(
        "popstate",
        () => {
          // The native swipe can restore the destination's scroll before Swup reads the source.
          const top = window.messageVisualHistory?.[location.pathname];
          if (top !== undefined) window.scrollTo({ top, behavior: "instant" });
        },
        true,
      );
    });
    try {
      const messages = await mobile.newPage();
      await messages.goto(homeUrl);
      const entrance = messages.locator('#site-footer a[data-reading-entry="message"]').first();
      await entrance.scrollIntoViewIfNeeded();
      const homePosition = await messages.evaluate(() => {
        window.messageHeader = document.querySelector("[data-site-header]");
        return scrollY;
      });
      assert.ok(homePosition > 0);
      await entrance.tap();
      await messages.waitForURL(messageUrl);
      const wall = messages.locator('[data-message-wall][aria-busy="false"]');
      await wall.locator("[data-message-id]").first().waitFor();
      const discussion = messages.locator("#message-comments");
      const editor = discussion.locator('[contenteditable="true"]');
      const reply = discussion.getByRole("button", { name: /^回复/ }).first();
      const commentStyles = messages.locator(
        'head link[rel="stylesheet"][href*="/plugins/PluginCommentNext/assets/static/comment-next.css"]',
      );
      await discussion.locator("h2").scrollIntoViewIfNeeded();
      await reply.tap();
      await editor.nth(1).waitFor();
      await commentStyles.evaluate((link) => {
        window.originalCommentStyles = link;
      });
      await messages.goBack({ waitUntil: "commit" });
      await messages.waitForFunction(
        (y) => scrollY === y && document.activeElement?.dataset.readingEntry === "message",
        homePosition,
      );
      assert.equal(
        await commentStyles.evaluate((link) => link === window.originalCommentStyles),
        true,
      );
      await messages.goForward({ waitUntil: "commit" });
      await wall.locator("[data-message-id]").first().waitFor();
      await discussion.locator("h2").scrollIntoViewIfNeeded();
      await reply.waitFor();
      assert.equal(
        await commentStyles.evaluate((link) => link === window.originalCommentStyles),
        true,
      );
      await messages.evaluate(() => {
        const discussion = document.querySelector("#message-comments");
        window.scrollBy(0, discussion.getBoundingClientRect().top + 120);
      });
      const commentStart = await discussion.evaluate((node) =>
        Number.parseFloat(getComputedStyle(node).scrollMarginTop),
      );
      const brand = messages.locator("a.brand[data-reading-navigation]");
      await brand.tap();
      await messages.locator("[data-reading-home]").waitFor();
      const release = await suspendRequests(
        (url) =>
          url.pathname.endsWith("/comments") && url.searchParams.get("withReplies") === "false",
        messages,
      );
      try {
        await messages.goBack({ waitUntil: "commit" });
        await messages
          .locator('[data-message-wall][aria-busy="true"]')
          .waitFor({ state: "attached" });
        await messages.waitForFunction(
          (top) =>
            Math.abs(
              document.querySelector("#message-comments").getBoundingClientRect().top - top,
            ) <= 2,
          commentStart,
        );
      } finally {
        await release();
      }
      await wall.locator("[data-message-id]").first().waitFor();
      await reply.waitFor();
      await messages.waitForFunction(
        (top) =>
          Math.abs(document.querySelector("#message-comments").getBoundingClientRect().top - top) <=
          2,
        commentStart,
      );
      await reply.tap();
      await editor.nth(1).waitFor();
      assert.equal(
        await messages.evaluate(
          () => window.messageHeader === document.querySelector("[data-site-header]"),
        ),
        true,
      );
      console.log(
        engine + " passed message replies, wall restoration and history in the same document",
      );
      if (friendUrl) {
        await brand.tap();
        await messages.locator("[data-reading-home]").waitFor();
        await messages.locator('#site-footer a[data-reading-entry="links"]').first().tap();
        const friendPage = messages.locator(".links-page[data-reading-links]");
        await friendPage.waitFor();
        const messageLink = messages.locator(
          `#site-navigation a[data-reading-navigation][href=${JSON.stringify(new URL(messageUrl).pathname)}]`,
        );
        const openMobileMenu = async () => {
          await messages.locator("[data-open-menu]").tap();
          await messages
            .locator("#site-navigation details[data-menu]")
            .filter({
              has: messages.locator(`a[href=${JSON.stringify(new URL(messageUrl).pathname)}]`),
            })
            .locator(":scope > summary")
            .tap();
        };
        await openMobileMenu();
        const friendTop = await friendPage.evaluate(() => {
          window.scrollTo({ top: 160, behavior: "instant" });
          return scrollY;
        });
        assert.ok(friendTop > 0);
        const releaseFirstWall = await suspendRequests(
          (url) =>
            url.pathname.endsWith("/comments") && url.searchParams.get("withReplies") === "false",
          messages,
        );
        let composeTop;
        try {
          await messageLink.tap();
          await messages
            .locator('[data-message-wall][aria-busy="true"]')
            .waitFor({ state: "attached" });
          const pageHistoryLength = await messages.evaluate(() => history.length);
          await messages.locator(".message-compose-trigger").tap();
          await messages.waitForURL(`${messageUrl}#message-comments`);
          assert.equal(await messages.evaluate(() => history.length), pageHistoryLength);
          assert.equal(await discussion.evaluate((node) => node === document.activeElement), true);
          composeTop = await discussion.evaluate((node) => node.getBoundingClientRect().top);
        } finally {
          await releaseFirstWall();
        }
        await wall.locator("[data-message-id]").first().waitFor();
        assert.ok(
          Math.abs(
            (await discussion.evaluate((node) => node.getBoundingClientRect().top)) - composeTop,
          ) <= 4,
        );
        await reply.tap();
        await editor.nth(1).waitFor();
        await messages.evaluate(() => {
          window.friendScrollFrames = null;
          document.addEventListener(
            "swup:content:scroll",
            () => {
              const frames = [scrollY];
              const end = performance.now() + 400;
              function sample(time) {
                frames.push(scrollY);
                if (time < end) requestAnimationFrame(sample);
                else window.friendScrollFrames = frames;
              }
              requestAnimationFrame(sample);
            },
            { once: true },
          );
        });
        await messages.goBack({ waitUntil: "commit" });
        await friendPage.waitFor();
        const frames = await messages.waitForFunction(() => window.friendScrollFrames);
        assert.ok(
          (await frames.jsonValue()).every((top) => Math.abs(top - friendTop) <= 2),
          "The reply editor's scroll must not continue on the restored friend links page",
        );
        await messages.goForward({ waitUntil: "commit" });
        await messages.waitForURL(`${messageUrl}#message-comments`);
        await wall.locator("[data-message-id]").first().waitFor();
        assert.ok(
          await discussion.evaluate((node) => node.getBoundingClientRect().top < innerHeight),
        );
        await messages.setViewportSize({ width: 1436, height: 910 });
        const desktopColumns = await wall.evaluate(async (node) => {
          const readColumns = () => getComputedStyle(node).gridTemplateColumns.split(" ").length;
          const before = readColumns();
          // A retained plugin stylesheet may follow the current page stylesheet.
          const links = document.querySelector('head link[rel="stylesheet"][href*="/links-"]');
          if (!links) throw new Error("Missing retained Links stylesheet");
          document.head.append(links);
          await new Promise(requestAnimationFrame);
          return [before, readColumns()];
        });
        assert.deepEqual(desktopColumns, [4, 4]);
        console.log(engine + " kept the links viewport and desktop wall columns on revisits");

        await messages.setViewportSize({ width: 390, height: 844 });
        await messages.goto(friendUrl);
        await messages.waitForSelector("html.swup-enabled", { state: "attached" });
        const swipeFriendTop = await friendPage.evaluate(() => {
          window.scrollTo({ top: 650, behavior: "instant" });
          return scrollY;
        });
        await openMobileMenu();
        const hasNavigation = await messages.evaluate(() => Boolean(window.navigation));
        await messageLink.tap();
        await wall.locator("[data-message-id]").first().waitFor();
        if (hasNavigation) {
          assert.equal(
            await messages.locator("[data-open-menu]").getAttribute("aria-expanded"),
            "false",
          );
          await discussion.locator("h2").scrollIntoViewIfNeeded();
          await reply.tap();
          await editor.nth(1).waitFor();
          const start = await messages.evaluate(
            () =>
              new Promise((resolve) => {
                let top = scrollY;
                let lastChange = performance.now();
                function settle(time) {
                  if (scrollY !== top) {
                    top = scrollY;
                    lastChange = time;
                  }
                  if (time - lastChange >= 120) resolve(top);
                  else requestAnimationFrame(settle);
                }
                requestAnimationFrame(settle);
              }),
          );
          const positions = {
            [new URL(friendUrl).pathname]: swipeFriendTop,
            [new URL(messageUrl).pathname]: start,
          };
          assert.ok(start - swipeFriendTop > 700);
          await messages.evaluate((positions) => {
            window.messageVisualHistory = positions;
            window.visualPagePositions = [];
            document.addEventListener("swup:page:view", () => {
              const comments = document.getElementById("message-comments");
              window.visualPagePositions.push({
                path: location.pathname,
                top: comments?.getBoundingClientRect().top ?? scrollY,
              });
            });
          }, positions);
          await messages.goBack({ waitUntil: "commit" });
          await friendPage.waitFor();
          await messages.goForward({ waitUntil: "commit" });
          await wall.locator("[data-message-id]").first().waitFor();
          await messages.goBack({ waitUntil: "commit" });
          await friendPage.waitFor();
          const releaseLastWall = await suspendRequests(
            (url) =>
              url.pathname.endsWith("/comments") && url.searchParams.get("withReplies") === "false",
            messages,
          );
          try {
            await messages.goForward({ waitUntil: "commit" });
            await messages.waitForFunction(() => window.visualPagePositions.length === 4);
            const restingTop = await messages.evaluate(() => scrollY);
            await messages.mouse.wheel(0, 120);
            await messages.waitForFunction((top) => scrollY > top + 30, restingTop);
          } finally {
            await releaseLastWall();
          }
          await wall.locator("[data-message-id]").first().waitFor();
          const restored = await messages.evaluate(() => window.visualPagePositions);
          assert.equal(restored.length, 4);
          for (const { path, top } of restored) {
            const expected = path === new URL(messageUrl).pathname ? commentStart : positions[path];
            assert.ok(Math.abs(top - expected) <= 2, `${path} first rendered at ${top}`);
          }
          console.log(
            engine + " restored the comment section and accepted the first scroll during loading",
          );
        }
      }
    } finally {
      await mobile.close();
    }
  }
  if (galleryUrl) {
    const galleryPage = await context.newPage();
    await galleryPage.emulateMedia({ reducedMotion: "no-preference" });
    await galleryPage.goto(homeUrl);
    await galleryPage.waitForSelector("html.swup-enabled");
    const entrance = galleryPage.locator('a[data-reading-entry="home-photos"]');
    await entrance.scrollIntoViewIfNeeded();
    const departure = await galleryPage.evaluate(() => {
      window.galleryHeader = document.querySelector("[data-site-header]");
      window.navigationMotions = [];
      document.addEventListener("animationstart", (event) => {
        if (!["navigation-fade-in", "navigation-title-in"].includes(event.animationName)) return;
        const target = event.target;
        const animation = target
          .getAnimations()
          .find((item) => item.animationName === event.animationName);
        const first = animation.effect.getKeyframes()[0];
        window.navigationMotions.push([
          target.id ||
            (target === document.querySelector("#main-content h1")
              ? "title"
              : target.matches("[data-photo-results]")
                ? "results"
                : "unexpected"),
          animation.effect.getTiming().duration,
          event.animationName === "navigation-title-in"
            ? new DOMMatrix(first.transform).m42
            : Number(first.opacity),
        ]);
      });
      return scrollY;
    });
    await entrance.click();
    await galleryPage.waitForURL(galleryUrl);
    await galleryPage.waitForFunction(() => window.navigationMotions.length >= 2);
    const group = galleryPage.locator('.plugin-filters a[href*="group="]').first();
    await group.click();
    await galleryPage.waitForFunction(() =>
      document.querySelector('.plugin-filters [aria-current="page"]')?.href.includes("group="),
    );
    await galleryPage.waitForFunction(() => window.navigationMotions.length >= 3);
    const first = galleryPage.locator(".photo-card").first();
    const original = await first.evaluate((link) => link.href);
    await first.click();
    await galleryPage.waitForFunction(
      (src) =>
        [...document.querySelectorAll(".pswp img.pswp__img")].some(
          (img) => img.src === src && img.naturalWidth,
        ),
      original,
    );
    await galleryPage.locator(".pswp__button--close").click();
    await galleryPage.waitForSelector(".pswp", { state: "detached" });
    assert.equal(await first.evaluate((card) => card === document.activeElement), true);
    await galleryPage.goBack({ waitUntil: "commit" });
    await galleryPage.waitForURL(galleryUrl);
    await galleryPage.goBack({ waitUntil: "commit" });
    await galleryPage.waitForURL(homeUrl);
    await galleryPage.waitForFunction(
      (y) => scrollY === y && document.activeElement?.matches('[data-reading-entry="home-photos"]'),
      departure,
    );
    assert.equal(await entrance.evaluate((link) => link === document.activeElement), true);
    assert.equal(
      await galleryPage.evaluate(
        () => window.galleryHeader === document.querySelector("[data-site-header]"),
      ),
      true,
    );
    assert.deepEqual(await galleryPage.evaluate(() => window.navigationMotions.sort()), [
      ["main-content", 160, 0.72],
      ["results", 150, 0.88],
      ["title", 160, 4],
    ]);

    for (const reduced of ["theme", "system"]) {
      await galleryPage.evaluate((mode) => {
        document.documentElement.dataset.motion = mode === "theme" ? "reduced" : "full";
      }, reduced);
      await galleryPage.emulateMedia({
        reducedMotion: reduced === "system" ? "reduce" : "no-preference",
      });
      await entrance.click();
      await galleryPage.locator('.plugin-filters [aria-current="page"]').waitFor();
      await galleryPage.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
      assert.equal(await galleryPage.evaluate(() => window.navigationMotions.length), 3);
      await galleryPage.goBack({ waitUntil: "commit" });
      await entrance.waitFor();
    }
    await galleryPage.emulateMedia({ reducedMotion: "no-preference" });

    await galleryPage.setViewportSize({ width: 390, height: 844 });
    await galleryPage.goto(homeUrl);
    await galleryPage.waitForSelector("html.swup-enabled");
    await galleryPage.evaluate(() => {
      const header = document.querySelector("[data-site-header]");
      const nav = header.querySelector(".nav-container");
      const pixel = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      window.headerSamples = [];
      window.readHeader = () => {
        const bounds = header.getBoundingClientRect();
        const surface = getComputedStyle(header, "::before");
        const paint = getComputedStyle(header);
        pixel.clearRect(0, 0, 1, 1);
        pixel.fillStyle = paint.backgroundColor;
        pixel.fillRect(0, 0, 1, 1);
        return {
          sameHeader: header.isConnected,
          height: bounds.height,
          top: nav.getBoundingClientRect().top - bounds.top,
          scrolled: document.documentElement.dataset.scrolled === "true",
          y: scrollY,
          backdrop: surface.backdropFilter || surface.webkitBackdropFilter,
          tint: paint.backgroundColor,
          tintAlpha: pixel.getImageData(0, 0, 1, 1).data[3],
          border: paint.borderBottomColor,
          brand: getComputedStyle(header.querySelector(".brand-mark")).backgroundColor,
        };
      };
      const sample = () => window.headerSamples.push(window.readHeader());
      sample();
      document.addEventListener("swup:content:scroll", () => {
        sample();
        requestAnimationFrame(sample);
      });
    });
    await entrance.scrollIntoViewIfNeeded();
    const mobileDeparture = await galleryPage.evaluate(() => scrollY);
    assert.ok(mobileDeparture > 0);
    await galleryPage.waitForFunction(() => document.documentElement.dataset.scrolled === "true");
    const scrolledHeader = await galleryPage.evaluate(() => window.readHeader());
    await entrance.click();
    await galleryPage.waitForFunction(() => window.headerSamples.length === 3);
    assert.equal(galleryPage.url(), galleryUrl);

    async function restoreWithEarlyScroll(method, url, top) {
      const outgoing = await galleryPage.evaluate(() => window.readHeader());
      const release = await suspendRequests(url, galleryPage);
      const requested = galleryPage.waitForRequest((request) => request.url() === url);
      try {
        await Promise.all([galleryPage[method]({ waitUntil: "commit" }), requested]);
        await galleryPage.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), top);
        await galleryPage.waitForFunction(
          (scrolled) => (document.documentElement.dataset.scrolled === "true") === scrolled,
          top > 0,
        );
        const pending = await galleryPage.evaluate(() => window.readHeader());
        assert.deepEqual(pending, { ...outgoing, y: pending.y, scrolled: top > 0 });
      } finally {
        await release();
      }
    }

    await restoreWithEarlyScroll("goBack", homeUrl, 140);
    await galleryPage.waitForFunction(() => window.headerSamples.length === 5);
    assert.equal(galleryPage.url(), homeUrl);
    await restoreWithEarlyScroll("goForward", galleryUrl, 0);
    await galleryPage.waitForFunction(() => window.headerSamples.length === 7);
    assert.equal(galleryPage.url(), galleryUrl);
    const headerSamples = await galleryPage.evaluate(() => window.headerSamples);
    const [initial] = headerSamples;
    assert.equal(initial.backdrop, "none");
    assert.equal(initial.tintAlpha, 0);
    assert.equal(initial.border, "rgba(0, 0, 0, 0)");
    assert.equal(scrolledHeader.backdrop, "blur(12px)");
    assert.ok(scrolledHeader.tintAlpha > 0 && scrolledHeader.tintAlpha < 255);
    assert.notEqual(scrolledHeader.border, initial.border);
    assert.equal(scrolledHeader.height, initial.height);
    assert.equal(scrolledHeader.top, initial.top);
    for (const [index, sample] of headerSamples.entries()) {
      assert.equal(sample.y, index === 3 || index === 4 ? mobileDeparture : 0);
      assert.deepEqual(sample, sample.y > 0 ? scrolledHeader : initial);
    }
    await galleryPage.close();
    console.log(
      engine + " passed gallery history, lightbox and mobile header first-frame alignment",
    );
  }
  if (homeUrl) {
    const momentsPage = await context.newPage();
    await momentsPage.setViewportSize({ width: 390, height: 844 });
    await momentsPage.goto(homeUrl);
    await momentsPage.waitForSelector("html.swup-enabled");
    const entry = momentsPage
      .locator('.home-moment-entry[data-reading-entry="home-moment"]')
      .first();
    if (await entry.count()) {
      await entry.scrollIntoViewIfNeeded();
      const departure = await entry.evaluate((link) => ({
        hash: link.hash,
        top: link.getBoundingClientRect().top,
        document: performance.timeOrigin,
      }));
      await entry.click();
      const moment = momentsPage.locator(".moments-list > li[data-moment-target]");
      await moment.waitFor();
      await momentsPage.waitForFunction(
        (hash) => document.activeElement?.id === hash.slice(1),
        departure.hash,
      );
      const comments = moment.locator("[data-toggle-comments]");
      if (await comments.count()) {
        await comments.click();
        await moment
          .locator(".moment-comments :is(comment-next, comment-widget)")
          .waitFor({ state: "attached" });
        await comments.click();
      }
      const image = moment.locator(".moment-media a[data-image-preview]").first();
      if (await image.count()) {
        await image.click();
        await momentsPage.waitForSelector(".pswp img.pswp__img");
        await momentsPage.locator(".pswp__button--close").click();
        await momentsPage.waitForSelector(".pswp", { state: "detached" });
        assert.equal(await image.evaluate((link) => link === document.activeElement), true);
      }
      await momentsPage.goBack({ waitUntil: "commit" });
      await entry.waitFor();
      await momentsPage.waitForFunction(
        (hash) => document.activeElement?.hash === hash,
        departure.hash,
      );
      assert.equal(await momentsPage.evaluate(() => performance.timeOrigin), departure.document);
      assert.ok(
        Math.abs(
          (await entry.evaluate((link) => link.getBoundingClientRect().top)) - departure.top,
        ) <= 2,
      );
      await momentsPage.goForward({ waitUntil: "commit" });
      await moment.waitFor();
      assert.equal(await momentsPage.evaluate(() => performance.timeOrigin), departure.document);
      console.log(
        engine + " reached the moment anchor and restored the homepage entry in the same document",
      );
    }
    await momentsPage.close();
  }
  await context.close();
} finally {
  await browser.close();
}
