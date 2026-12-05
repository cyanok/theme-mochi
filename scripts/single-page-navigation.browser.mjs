import assert from "node:assert/strict";
import { test } from "node:test";

import { chromium, webkit } from "playwright";

// Use an isolated Halo site with two published project pages, an about page and the official widget.
// Counter requests go to Halo. Each successfully displayed page records a real visit.
const [homeUrl] = process.argv.slice(2);
if (!homeUrl) throw new Error("Usage: node scripts/single-page-navigation.browser.mjs <home-url>");
const engine = process.env.MOCHI_BROWSER ?? "webkit";
assert.ok(["chromium", "webkit"].includes(engine));
const browser = await (engine === "webkit" ? webkit : chromium).launch({
  channel: engine === "chromium" ? process.env.MOCHI_BROWSER_CHANNEL : undefined,
});
const ready = (page) => page.locator("html.swup-enabled:not(.is-changing)").waitFor();

async function open(t) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 3,
  });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const documents = [],
    counters = [],
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) documents.push(r.url());
  });
  page.on("response", (r) => {
    if (new URL(r.url()).pathname.endsWith("/trackers/counter")) {
      const { group, plural, name, url } = r.request().postDataJSON();
      counters.push([r.ok(), group, plural, name, new URL(url, homeUrl).pathname]);
    }
  });
  return { page, documents, counters, errors };
}
const signature = (name, url) => [
  true,
  "content.halo.run",
  "singlepages",
  name,
  new URL(url).pathname,
];
async function counted(counters, expected) {
  for (let i = 0; i < 100 && counters.length < expected.length; i++)
    await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(counters, expected);
}
async function inspectComments(page, name) {
  const comments = page.locator("#comments");
  await comments.scrollIntoViewIfNeeded();
  const editor = comments.locator('[contenteditable="true"]:visible, textarea:visible').first();
  await editor.waitFor();
  const widget = comments.locator("comment-widget");
  assert.equal(await widget.count(), 1);
  assert.deepEqual(
    await widget.evaluate((el) =>
      ["group", "kind", "name"].map((k) => el[k] || el.getAttribute(k)),
    ),
    ["content.halo.run", "SinglePage", name],
  );
  return editor;
}
try {
  for (const entry of ["project-open", "project-preview"]) {
    await test(`横滑到第二张作品，由 ${entry} 进入，再后退和前进`, async (t) => {
      const { page, documents, counters, errors } = await open(t);
      await page.goto(homeUrl);
      await ready(page);
      const home = await page.locator("[data-reading-home]").getAttribute("data-reading-home");
      const card = page.locator(".home-project-card").nth(1);
      const link = card.locator(`[data-reading-entry="${entry}"]`);
      const destination = await link.evaluate((el) => el.href);
      await card.evaluate((el) =>
        el.scrollIntoView({ block: "center", inline: "start", behavior: "instant" }),
      );
      await page.waitForTimeout(350);
      const before = await card.evaluate((el) => [
        el.getBoundingClientRect().top,
        el.parentElement.scrollLeft,
        scrollY,
      ]);
      assert.ok(before[1] > 100 && before[2] > 200);
      await counted(counters, [signature(home, homeUrl)]);
      await link.tap();
      await page.locator(".single-page[data-reading-page]").waitFor();
      await ready(page);
      const name = await page.locator(".single-page").getAttribute("data-reading-page");
      assert.equal(page.url(), destination);
      const expected = [signature(home, homeUrl), signature(name, destination)];
      await counted(counters, expected);
      await inspectComments(page, name);
      // Sample before history traversal, including the first animation frame of the restored home.
      await page.evaluate(() => {
        window.projectFrames = [];
        const frame = () => {
          const el = document.querySelectorAll(".home-project-card")[1];
          if (el)
            window.projectFrames.push([
              el.getBoundingClientRect().top,
              el.parentElement.scrollLeft,
              scrollY,
            ]);
          if (window.projectFrames.length < 40) requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
        history.back();
      });
      await page.waitForFunction(() => window.projectFrames.length >= 40);
      await ready(page);
      assert.equal(page.url(), homeUrl);
      const frames = await page.evaluate(() => window.projectFrames);
      t.diagnostic(JSON.stringify({ engine, before, first: frames[0], last: frames.at(-1) }));
      // The absolute scroll can change when an asynchronous section above the projects changes height.
      for (const [top, left] of frames) {
        assert.ok(
          Math.abs(top - before[0]) <= 2,
          `card vertical offset ${top}, expected ${before[0]}`,
        );
        assert.ok(Math.abs(left - before[1]) <= 2, `project strip ${left}, expected ${before[1]}`);
      }
      assert.equal(
        await page.evaluate(() => document.activeElement?.dataset.readingEntry),
        entry === "project-preview" ? "project-title" : entry,
      );
      assert.equal(await card.evaluate((el) => el.contains(document.activeElement)), true);
      await page.evaluate(() => history.forward());
      await page.locator(".single-page[data-reading-page]").waitFor();
      await ready(page);
      await inspectComments(page, name);
      await counted(counters, [...expected, ...expected]);
      assert.deepEqual(documents, [homeUrl]);
      assert.deepEqual(errors, []);
    });
  }
  await test("正文需要整页脚本时，原生后退仍找回横滑过的作品", async (t) => {
    const { page, documents, counters, errors } = await open(t);
    await page.goto(homeUrl);
    await ready(page);
    const card = page.locator(".home-project-card").nth(1);
    const link = card.locator(".home-project-open");
    const url = await link.evaluate((el) => el.href);
    const home = await page.locator("[data-reading-home]").getAttribute("data-reading-home");
    // A custom body script makes the real Halo response require a full document load.
    await page.route(url, async (route) => {
      const res = await route.fetch();
      const html = (await res.text()).replace(
        /(id="article-content"[^>]*>)/,
        "$1<script>window.projectScriptStarted=true;</script>",
      );
      await route.fulfill({ response: res, body: html });
    });
    await card.evaluate((el) =>
      el.scrollIntoView({ block: "center", inline: "start", behavior: "instant" }),
    );
    const position = () =>
      card.evaluate((el) => [el.getBoundingClientRect().top, el.parentElement.scrollLeft]);
    await page.waitForFunction(
      () => document.querySelector("#home-projects-list").scrollLeft > 100,
    );
    const before = await position();
    await link.tap();
    await page.waitForFunction(() => window.projectScriptStarted === true);
    const name = await page.locator(".single-page").getAttribute("data-reading-page");
    await counted(counters, [signature(home, homeUrl), signature(name, url)]);
    assert.deepEqual(documents, [homeUrl, url]);
    await page.goBack();
    await card.waitFor();
    await ready(page);
    const after = await position();
    assert.ok(Math.abs(after[0] - before[0]) <= 2);
    assert.ok(Math.abs(after[1] - before[1]) <= 2);
    assert.deepEqual(errors, []);
  });
  await test("关于页草稿离页后可续写，直达与刷新各计一次", async (t) => {
    const { page, documents, counters, errors } = await open(t);
    await page.goto(homeUrl);
    await ready(page);
    const home = await page.locator("[data-reading-home]").getAttribute("data-reading-home");
    await counted(counters, [signature(home, homeUrl)]);
    await page.locator(".home-about").tap();
    await page.locator(".single-page[data-reading-page]").waitFor();
    await ready(page);
    const url = page.url();
    const name = await page.locator(".single-page").getAttribute("data-reading-page");
    const expected = [signature(home, homeUrl), signature(name, url)];
    const editor = await inspectComments(page, name);
    await editor.tap();
    await page.keyboard.type("Mochi draft");
    await page.evaluate(() => history.back());
    await page.waitForURL(homeUrl);
    await ready(page);
    await counted(counters, [...expected, signature(home, homeUrl)]);
    assert.deepEqual(documents, [homeUrl]);
    await page.goto(url);
    await ready(page);
    const restored = await inspectComments(page, name);
    assert.equal(await restored.evaluate((el) => el.value ?? el.textContent), "Mochi draft");
    await restored.fill("");
    await page.reload();
    await ready(page);
    await inspectComments(page, name);
    await counted(counters, [
      ...expected,
      signature(home, homeUrl),
      signature(name, url),
      signature(name, url),
    ]);
    assert.deepEqual(documents, [homeUrl, url, url]);
    assert.deepEqual(errors, []);
  });
} finally {
  await browser.close();
}
