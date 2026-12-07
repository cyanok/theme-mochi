import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { JSDOM } from "jsdom";

import { markReadingMenu } from "../../src/assets/js/reading-menu.ts";
import { canStartReading, prepareReadingPage } from "../../src/assets/js/reading-response.ts";

await test("主菜单按 Halo 路由接管阅读集合，保留插件页、外链和新窗口", () => {
  const dom = new JSDOM(
    `<nav data-reading-blog="/" data-reading-archives="/timeline" data-reading-categories="/topics" data-reading-tags="/labels">
      <a href="/">博客</a><a href="https://site.example/timeline" target="_self">归档</a><a href="/archives">旧地址</a>
      <a href="/topics">分类</a><a href="/labels">标签</a><a href="/categories">旧分类</a>
      <a href="/my-work" data-reading-page-link>作品</a><a href="/my-work" target="_blank" data-reading-page-link>新窗口作品</a>
      <a href="https://other.example/work" data-reading-page-link>外站作品</a><a href="/moments">瞬间</a><a href="/photos">图库</a><a href="/douban">影视</a>
      <a href="/timeline/2026">年份</a><a href="/timeline?x=1">查询</a>
      <a href="https://other.example/timeline">外站</a>
      <a href="/timeline" target="_blank">新窗口</a><a href="/#top">锚点</a>
    </nav>`,
    { url: "https://site.example/" },
  );
  const nav = dom.window.document.querySelector("nav");
  markReadingMenu(nav, dom.window.document.baseURI);
  assert.deepEqual(
    [...nav.querySelectorAll("[data-reading-navigation]")].map((link) => link.textContent),
    ["博客", "归档", "分类", "标签", "作品"],
  );
  dom.window.close();
});

await test("Logo 及同址主菜单默认接入配置的个人主页，保留其它独立页、新窗口与外链", () => {
  for (const [href, target, home, expectedBrand, expectedMenu] of [
    ["/", "", false, true, true],
    ["/home", "", false, false, false],
    ["/portfolio", "", true, true, true],
    ["/portfolio", "_blank", true, false, true],
    ["/", "_blank", false, false, true],
    ["https://other.example/home", "", true, false, false],
  ]) {
    const dom = new JSDOM(
      `<header><a class="brand" href="${href}" target="${target}" ${home ? "data-reading-home-link" : ""}></a>
        <nav data-reading-blog="/"><a href="${href}"></a><a href="${href}" target="_blank"></a></nav></header>`,
      { url: "https://site.example/" },
    );
    const doc = dom.window.document;
    markReadingMenu(doc.querySelector("nav"), doc.baseURI);
    assert.equal(
      doc.querySelector(".brand").hasAttribute("data-reading-navigation"),
      expectedBrand,
    );
    assert.equal(doc.querySelector("nav a").hasAttribute("data-reading-navigation"), expectedMenu);
    assert.equal(
      doc.querySelector('nav a[target="_blank"]').hasAttribute("data-reading-navigation"),
      false,
    );
    dom.window.close();
  }
});

const tracker =
  '<script src="/halo-tracker.js" data-group="content.halo.run" data-plural="posts" data-name="article-b"></script>';

await test("只接管支持版本的原生友链入口，查询结果和新窗口保持原行为", () => {
  const dom = new JSDOM(
    `<nav data-reading-links="/links"><a href="/links">友链</a>
       <a href="/links?applied=success">申请结果</a></nav>
     <footer id="site-footer"><nav class="footer-groups">
       <a href="https://site.example/links">友链</a>
       <a href="/links" target="_blank">新窗口</a>
       <a href="https://other.example/links">外站</a>
     </nav></footer>`,
    { url: "https://site.example/" },
  );
  const doc = dom.window.document;
  markReadingMenu(doc.querySelector("nav"), doc.baseURI);
  assert.equal(doc.querySelectorAll("[data-reading-navigation]").length, 1);
  assert.equal(doc.querySelectorAll('[data-reading-entry="links"]').length, 1);
  doc.body.innerHTML = '<main><section class="links-page"></section></main>';
  assert.equal(prepareReadingPage(doc), null);
  doc.querySelector(".links-page").setAttribute("data-reading-links", "true");
  assert.deepEqual(prepareReadingPage(doc), {});
  assert.equal(canStartReading(doc, false), true);
  assert.equal(canStartReading(doc, true), false);
  dom.window.close();
});

function article(head, content = "") {
  return new JSDOM(
    `<head>${head}</head><main><article class="post-page" data-reader-post="article-b"><div id="article-content">${content}</div></article></main>`,
  ).window.document;
}

await test("切页只接手当前文章的原生计数，Head 不再加载同一 tracker", () => {
  const page = article(tracker);
  assert.deepEqual(prepareReadingPage(page), { counter: { name: "article-b", plural: "posts" } });
  assert.equal(page.head.querySelector("script"), null);
  assert.deepEqual(prepareReadingPage(article("")), {});
  assert.deepEqual(
    prepareReadingPage(new JSDOM("<main data-reading-list></main>").window.document),
    {},
  );
  assert.equal(prepareReadingPage(new JSDOM("<main>Login</main>").window.document), null);
});

await test("个人主页只接受当前独立页面的标准 tracker", () => {
  const home = (head) =>
    new JSDOM(`<head>${head}</head><main><header data-reading-home="home"></header></main>`).window
      .document;
  const singlePage = tracker.replace("posts", "singlepages").replace("article-b", "home");
  assert.deepEqual(prepareReadingPage(home(singlePage)), {
    counter: { name: "home", plural: "singlepages" },
  });
  assert.equal(prepareReadingPage(home(tracker)), null);
  assert.equal(canStartReading(home(""), false), false);
});

await test("留言页只接管已标记的公开模板，并使用该独立页的统计主体", () => {
  const independentTracker = tracker.replace("posts", "singlepages").replace("article-b", "wall");
  const message = (attribute, head = independentTracker) =>
    new JSDOM(`<head>${head}</head><main><article data-message-page ${attribute}></article></main>`)
      .window.document;
  assert.deepEqual(prepareReadingPage(message('data-reading-message="wall"')), {
    counter: { name: "wall", plural: "singlepages" },
  });
  assert.equal(prepareReadingPage(message('data-reading-message="another-page"')), null);
  assert.equal(prepareReadingPage(message("")), null);
  assert.equal(canStartReading(message('data-reading-message="wall"', ""), false), false);
});

await test("图库仅接管渲染了支持标记且未启动专用脚本的主题页面", () => {
  const gallery = (attributes, head = "") =>
    new JSDOM(`<head>${head}</head><main><div data-photo-gallery ${attributes}></div></main>`)
      .window.document;
  assert.equal(canStartReading(gallery("data-reading-gallery"), false), true);
  assert.equal(canStartReading(gallery("data-reading-gallery"), true), false);
  assert.deepEqual(prepareReadingPage(gallery("data-reading-gallery")), {});
  assert.equal(prepareReadingPage(gallery("")), null);
  assert.equal(
    prepareReadingPage(
      gallery(
        "data-reading-gallery",
        '<script src="/plugins/PluginLightGallery/init.js"></script>',
      ),
    ),
    null,
  );
});

await test("瞬间菜单和列表只接入支持版本，正文脚本保留原生启动", () => {
  const dom = new JSDOM(
    '<nav data-reading-moments="/moments"><a href="/moments">瞬间</a><a href="/moments?tag=tag">标签</a></nav>',
    { url: "https://site.example/" },
  );
  const nav = dom.window.document.querySelector("nav");
  markReadingMenu(nav, dom.window.document.baseURI);
  assert.deepEqual(
    [...nav.querySelectorAll("[data-reading-navigation]")].map((a) => a.textContent),
    ["瞬间"],
  );
  dom.window.close();

  for (const [marker, script, soft] of [
    ["data-reading-list='moments'", "", true],
    ["", "", false],
    ["data-reading-list='moments'", "<script></script>", false],
  ]) {
    const { window } = new JSDOM(
      `<main><div class="moments-feed" ${marker}><div class="moment-text">${script}</div></div></main>`,
    );
    assert.equal(canStartReading(window.document, false), soft);
    assert.deepEqual(prepareReadingPage(window.document), soft ? {} : null);
    window.close();
  }
});

await test("定制统计、主体不一致与重复 tracker 交回整页加载", () => {
  for (const head of [
    tracker.replace("data-group", 'data-auto-track="false" data-group'),
    tracker.replace("/halo-tracker.js", "/halo-tracker.js?custom"),
    tracker.replace("article-b", "article-a"),
    tracker.repeat(2),
  ]) {
    const page = article(head);
    assert.equal(canStartReading(page, true), false);
    assert.equal(prepareReadingPage(page), null);
    assert.ok(page.querySelector("script"));
  }
});

await test("直达只在 Halo 完成当前文章的首次计数后接管，列表可独立启动", async () => {
  const source = readFileSync(
    new URL("../../src/partials/reading-tracker.html", import.meta.url),
    "utf8",
  );
  const bootstrap = JSDOM.fragment(source).querySelector("script");
  bootstrap.dataset.readingSubject = "article-b";
  bootstrap.dataset.readingPlural = "posts";
  const dom = new JSDOM(
    `<head>${bootstrap.outerHTML}${tracker}</head><article class="post-page" data-reader-post="article-b"></article>`,
    { runScripts: "dangerously" },
  );
  try {
    const { document } = dom.window;
    await Promise.resolve(); // Let the parser's head mutations reach the observer.
    const native = document.querySelector("script[src]");
    assert.equal(native.dataset.autoTrack, "false");
    assert.equal(canStartReading(document, false), false);
    let views = 0;
    dom.window.haloTracker = { trackView: () => views++ };
    native.dispatchEvent(new dom.window.Event("load"));
    assert.equal(views, 0);
    dom.window.dispatchEvent(new dom.window.Event("load"));
    dom.window.dispatchEvent(new dom.window.Event("load"));
    assert.equal(views, 1);
    assert.equal(canStartReading(document, true), true);
    assert.equal(native.isConnected, true);
  } finally {
    dom.window.close();
  }
  assert.equal(canStartReading(article(tracker), true), false);
  assert.equal(canStartReading(article(""), false), false);
  const list = new JSDOM("<main data-reading-list></main>").window.document;
  assert.equal(canStartReading(list, false), true);
  assert.equal(canStartReading(list, true), false);
});

await test("普通段落允许 Text Diagram 的空引导，实际图表与其他正文脚本保留整页初始化", () => {
  const bootstrap =
    '<script src="/plugins/text-diagram/assets/static/mermaid.min.js"></script><script>mermaid.run({});</script>';
  assert.deepEqual(prepareReadingPage(article(tracker, bootstrap)), {
    counter: { name: "article-b", plural: "posts" },
  });
  assert.equal(
    prepareReadingPage(article(tracker, bootstrap + "<text-diagram></text-diagram>")),
    null,
  );
  assert.equal(prepareReadingPage(article(tracker, "<script>startWidget()</script>")), null);
});

await test("只接管具有 Halo 模块与目标容器的官方评论，声明式评论保持自动挂载", () => {
  const page = article(tracker);
  const body = page.createElement("div");
  body.className = "comment-body";
  page.querySelector("article").append(body);
  body.innerHTML =
    '<div id="comment-target"></div><script type="module" data-pjax>init("#comment-target")</script>';
  assert.equal(prepareReadingPage(page), null);
  const native = page.querySelector('script[src="/halo-tracker.js"]');
  native.mochiInitialView = true;
  assert.equal(canStartReading(page, true), false);
  const comments = page.createElement("section");
  comments.id = "comments";
  body.replaceWith(comments);
  comments.append(body);
  const asset = "/plugins/PluginCommentWidget/assets/static/comment-widget.js?version=3.5.1";
  page.head.insertAdjacentHTML("beforeend", `<link rel="modulepreload" href="${asset}">`);
  body.innerHTML = `<div id="comment-target"></div><script type="module" data-pjax>import { init } from "${asset}"; init("#comment-target", {})</script>`;
  assert.equal(canStartReading(page, true), true);
  assert.deepEqual(prepareReadingPage(page.cloneNode(true)), {
    comments: { module: asset, id: "comment-target", kind: "Post", name: "article-b" },
    counter: { name: "article-b", plural: "posts" },
  });
  const singlePage = page.cloneNode(true);
  const single = singlePage.querySelector("article");
  single.className = "single-page";
  single.removeAttribute("data-reader-post");
  single.dataset.readingPage = "project";
  const pageTracker = singlePage.querySelector('script[src="/halo-tracker.js"]');
  assert.equal(prepareReadingPage(singlePage), null);
  pageTracker.dataset.name = "project";
  pageTracker.dataset.plural = "singlepages";
  assert.deepEqual(prepareReadingPage(singlePage), {
    comments: { module: asset, id: "comment-target", kind: "SinglePage", name: "project" },
    counter: { name: "project", plural: "singlepages" },
  });
  single.removeAttribute("data-reading-page");
  assert.equal(prepareReadingPage(singlePage), null);
  body.append(page.createElement("script"));
  assert.equal(prepareReadingPage(page), null);
  body.innerHTML = '<comment-widget kind="Post" name="article-b"></comment-widget>';
  assert.equal(canStartReading(page, true), true);
  assert.deepEqual(prepareReadingPage(page), { counter: { name: "article-b", plural: "posts" } });
});

await test("按目标页头的 LightGallery 注入决定整页加载，保留原生 tracker", () => {
  const lightbox =
    '<script defer src="/plugins/PluginLightGallery/assets/static/js/lightgallery.min.js"></script>';
  const page = article(tracker + lightbox, "<img src='/photo.jpg'>");
  assert.equal(prepareReadingPage(page), null);
  assert.ok(page.querySelector('script[src="/halo-tracker.js"]'));
  assert.deepEqual(prepareReadingPage(article(tracker, "<img src='/photo.jpg'>")), {
    counter: { name: "article-b", plural: "posts" },
  });
});
