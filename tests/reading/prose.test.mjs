import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import vm from "node:vm";

import { JSDOM } from "jsdom";

import { initImageGlow, initProse } from "../../src/assets/js/prose.ts";
import { hasLightGallery } from "../../src/assets/js/reading-response.ts";

await test("两种正文任务列表保留状态并禁用操作，普通表单复选框保持可用", () => {
  const { window } = new JSDOM(`
    <div class="prose">
      <ul data-type="taskList">
        <li data-type="taskItem" data-checked="true">
          <label><input type="checkbox" checked><span></span></label>
          <div><p>完成事项</p></div>
        </li>
        <li data-type="taskItem" data-checked="false">
          <label><input type="checkbox"><span></span></label>
          <div><p>未完成事项</p></div>
        </li>
      </ul>
      <ul class="contains-task-list">
        <li class="task-list-item"><input type="checkbox" checked disabled>完成事项</li>
        <li class="task-list-item"><p><input type="checkbox">未完成事项</p></li>
      </ul>
      <form><label><input type="checkbox">普通表单选项</label></form>
    </div>
  `);
  try {
    initProse(window.document.querySelector(".prose"));
    const inputs = [...window.document.querySelectorAll("input")];
    const formInput = inputs.pop();
    for (const input of inputs) {
      assert.equal(input.disabled, true);
      input.click();
    }
    assert.deepEqual(
      inputs.map((input) => input.checked),
      [true, false, true, false],
    );
    assert.equal(formInput.disabled, false);
    formInput.click();
    assert.equal(formInput.checked, true);
  } finally {
    window.close();
  }
});

await test("正文脚注修正双前缀锚点并保留每个引用，普通片段链接不受影响", () => {
  const { window } = new JSDOM(
    `
    <div class="prose">
      <sup class="footnote-ref"><a id="fnref1" href="#fn1">[1]</a></sup>
      <sup><a id="user-content-user-content-fnref-width" aria-describedby="footnote-label" href="#user-content-fn-width">2</a></sup>
      <sup><a id="user-content-user-content-fnref-width-2" aria-describedby="footnote-label" href="#user-content-fn-width">2</a></sup>
      <ol>
        <li id="fn1"><a class="footnote-backref" href="#fnref1">↩</a></li>
        <li id="user-content-user-content-fn-width">
          <a class="data-footnote-backref" href="#user-content-fnref-width">↩</a>
          <a class="data-footnote-backref" href="#user-content-fnref-width-2">↩</a>
        </li>
      </ol>
      <a class="footnote-backref" href="#outside">正文外的目标</a>
      <a class="footnote-backref" href="#malformed%ZZ">损坏的片段</a>
      <a href="#user-content-fn-width">普通链接</a>
    </div>
    <div id="user-content-outside"></div>
    `,
    { url: "https://mochi.test/article" },
  );
  try {
    const root = window.document.querySelector(".prose");
    initProse(root);
    initProse(root);
    const links = [...root.querySelectorAll("a")];
    assert.deepEqual(
      links.map((link) => link.getAttribute("href")),
      [
        "#fn1",
        "#user-content-user-content-fn-width",
        "#user-content-user-content-fn-width",
        "#fnref1",
        "#user-content-user-content-fnref-width",
        "#user-content-user-content-fnref-width-2",
        "#outside",
        "#malformed%ZZ",
        "#user-content-fn-width",
      ],
    );
    for (const link of links.slice(0, 6)) {
      const target = window.document.getElementById(link.hash.slice(1));
      assert.ok(target.hasAttribute("data-prose-footnote"));
      assert.equal(target.tabIndex, target.matches("a") ? 0 : -1);
    }
  } finally {
    window.close();
  }
});

const previewSource = stripTypeScriptTypes(
  await readFile(new URL("../../src/assets/js/content-images.ts", import.meta.url), "utf8"),
)
  .replace('import { hasLightGallery } from "./reading-response";', "")
  .replaceAll("export function", "function")
  .replace('import("./image-viewer")', "loadViewer()")
  .replace("location.assign(", "navigate(");

function previewFixture(article = false, plugin = false) {
  const dom = new JSDOM(
    `<html lang="zh-CN"><main><section id="a"><img src="/a.jpg" alt="A"><a href="/b.jpg"><img src="/b.jpg" alt="B"></a><a href="/article"><img src="/linked.jpg"></a><img class="emoji" src="/emoji.png"><img title="comment-next-lottie:test" src="/lottie.png"><img src="/vector.svg"><img src="/tiny.jpg" width="24" height="24"><custom-media><img src="/plugin.jpg"></custom-media></section><section id="b"><img src="/other.jpg"></section></main></html>`,
    { url: "https://mochi.test/article", runScripts: "outside-only" },
  );
  dom.window.hasLightGallery = hasLightGallery;
  const calls = [],
    navigations = [];
  let fail = false;
  const strips = [];
  dom.window.loadViewer = async () => {
    if (fail) throw Error("module unavailable");
    return {
      installImageThumbnails: (viewer, slides) => strips.push(slides),
      createImageViewer: (slides, trigger, options) => ({
        init() {
          calls.push({ slides, trigger, options });
        },
      }),
    };
  };
  dom.window.navigate = (url) => navigations.push(url);
  if (article) {
    const root = dom.window.document.querySelector("#a");
    root.id = "article-content";
    root.dataset.contentPreview = "true";
    if (plugin)
      dom.window.document.head.insertAdjacentHTML(
        "beforeend",
        '<script src="/plugins/PluginLightGallery/assets/static/js/lightgallery.min.js"></script>',
      );
    root.insertAdjacentHTML(
      "beforebegin",
      '<a class="post-cover-link" href="/cover.jpg" data-content-preview="true"><span class="prose-image post-cover-frame"><img src="/cover.jpg" alt="文章封面"></span></a>',
    );
  }
  vm.runInContext(
    article
      ? `${previewSource};initArticleImages();`
      : `${previewSource};initContentImages(document.querySelector('#a'));initContentImages(document.querySelector('#b'));`,
    dom.getInternalVMContext(),
  );
  return {
    dom,
    calls,
    strips,
    navigations,
    fail: () => {
      fail = true;
    },
    image: (alt) => dom.window.document.querySelector(`img[alt="${alt}"]`),
  };
}

await test("正文/瞬间预览按入口分组，保留导航图片链接并排除表情、Lottie和组件媒体", async () => {
  const f = previewFixture();
  const image = f.image("A");
  assert.equal(image.tabIndex, 0);
  assert.equal(image.getAttribute("aria-label"), "查看图片：A");
  assert.equal(image.hasAttribute("data-image-preview"), true);
  assert.equal(f.image("B").closest("a").hasAttribute("data-image-preview"), true);
  image.dispatchEvent(
    new f.dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
  );
  await new Promise(setImmediate);
  assert.equal(f.calls.length, 1);
  assert.deepEqual(
    Array.from(f.calls[0].slides, (s) => s.src),
    ["https://mochi.test/a.jpg", "https://mochi.test/b.jpg"],
  );
  assert.equal(f.calls[0].options.index, 0);
  assert.equal(
    f.dom.window.document.querySelector('a[href="/article"]').hasAttribute("aria-haspopup"),
    false,
  );
  assert.equal(f.dom.window.document.querySelector("img.emoji").hasAttribute("tabindex"), false);
  const modified = new f.dom.window.MouseEvent("click", {
    button: 0,
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  });
  f.image("B").dispatchEvent(modified);
  assert.equal(modified.defaultPrevented, false);
  f.dom.window.close();
});

await test("追加图片委托仍可用、不重复开启；模块失败转向原图，已有dialog不叠开", async () => {
  const f = previewFixture();
  const root = f.dom.window.document.querySelector("#a");
  const image = f.dom.window.document.createElement("img");
  image.src = "/added.jpg";
  image.alt = "Added";
  root.append(image);
  root.dispatchEvent(new f.dom.window.Event("page-appended"));
  assert.equal(image.tabIndex, 0);
  image.click();
  image.click();
  await new Promise(setImmediate);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].slides.length, 3);
  assert.equal(f.calls[0].options.index, 2);
  const dialog = f.dom.window.document.createElement("dialog");
  dialog.open = true;
  root.append(dialog);
  image.click();
  await new Promise(setImmediate);
  assert.equal(f.calls.length, 1);
  dialog.remove();
  f.fail();
  image.click();
  await new Promise(setImmediate);
  assert.deepEqual(f.navigations, ["https://mochi.test/added.jpg"]);
  assert.equal(image.hasAttribute("aria-busy"), false);
  image.click();
  image.remove();
  await new Promise(setImmediate);
  assert.equal(f.navigations.length, 1, "已离开的内容不因迟到模块失败跳转原图");
  f.dom.window.close();
});

await test("迟到的小图尺寸撤下无效键盘入口，损坏地址不阻止其他正文图片增强", () => {
  const f = previewFixture();
  const root = f.dom.window.document.querySelector("#a");
  const image = f.image("A");
  Object.defineProperties(image, { naturalWidth: { value: 24 }, naturalHeight: { value: 24 } });
  image.dispatchEvent(new f.dom.window.Event("load"));
  assert.equal(image.hasAttribute("tabindex"), false);
  assert.equal(image.hasAttribute("role"), false);
  assert.equal(image.hasAttribute("data-image-preview"), false);
  const broken = f.dom.window.document.createElement("img");
  broken.src = "http://[invalid";
  root.append(broken);
  root.dispatchEvent(new f.dom.window.Event("page-appended"));
  assert.equal(broken.hasAttribute("tabindex"), false);
  assert.equal(f.image("B").closest("a").getAttribute("aria-haspopup"), "dialog");
  f.dom.window.close();
});

await test("响应式缩略图不把密度修正尺寸传给预览，原图链接优先且普通图片复用真实尺寸", async () => {
  const f = previewFixture();
  const root = f.dom.window.document.querySelector("#a");
  const plain = f.image("A");
  Object.defineProperties(plain, { naturalWidth: { value: 800 }, naturalHeight: { value: 600 } });
  const image = f.image("B");
  image.srcset = "/b-small.jpg 400w, /b-large.jpg 1200w";
  image.sizes = "60px";
  Object.defineProperties(image, {
    currentSrc: { value: "https://mochi.test/b-large.jpg" },
    naturalWidth: { value: 60 },
    naturalHeight: { value: 51 },
  });
  root.dispatchEvent(new f.dom.window.Event("page-appended"));
  image.click();
  await new Promise(setImmediate);
  const slides = f.calls[0].slides;
  assert.equal(slides.length, 2, "响应式图片的较小 CSS 自然尺寸不代表表情");
  assert.equal(slides[0].width, 800);
  assert.equal(slides[0].height, 600);
  assert.equal(slides[1].src, "https://mochi.test/b.jpg");
  assert.equal(slides[1].width, 0, "交给现有按资源测量路径读取原图尺寸");
  assert.equal(slides[1].height, 0);
  // Without an original link, keep the browser-selected resource (including picture art direction).
  image.closest("a").replaceWith(image);
  const picture = f.dom.window.document.createElement("picture");
  image.before(picture);
  picture.innerHTML = '<source srcset="/b-large.jpg 2x">';
  picture.append(image);
  image.removeAttribute("srcset");
  root.dispatchEvent(new f.dom.window.Event("page-appended"));
  image.click();
  await new Promise(setImmediate);
  assert.equal(f.calls[1].slides[1].src, "https://mochi.test/b-large.jpg");
  assert.equal(f.calls[1].slides[1].width, 0);
  f.dom.window.close();
});

await test("文章封面与主题正文合组，双向打开保持顺序、动态追加且不混入其他区域", async () => {
  const f = previewFixture(true);
  const cover = f.dom.window.document.querySelector(".post-cover-link");
  assert.equal(cover.getAttribute("aria-haspopup"), "dialog");
  cover.querySelector("img").click();
  await new Promise(setImmediate);
  assert.deepEqual(
    Array.from(f.calls[0].slides, (s) => s.src),
    [cover.href, "https://mochi.test/a.jpg", "https://mochi.test/b.jpg"],
  );
  assert.equal(f.calls[0].options.index, 0);
  assert.equal(f.strips.length, 1);
  f.image("B").click();
  await new Promise(setImmediate);
  assert.equal(f.calls[1].options.index, 2);
  assert.equal(f.calls[1].slides.length, 3);
  const root = f.dom.window.document.querySelector("#article-content");
  root.insertAdjacentHTML("beforeend", '<img src="/added.jpg" alt="Added">');
  root.dispatchEvent(new f.dom.window.Event("page-appended"));
  f.image("Added").click();
  await new Promise(setImmediate);
  assert.equal(f.calls[2].slides.length, 4);
  assert.equal(f.calls[2].options.index, 3);
  f.fail();
  cover.querySelector("img").click();
  await new Promise(setImmediate);
  assert.deepEqual(f.navigations, [cover.href]);
  f.dom.window.close();
});

await test("LightGallery 所有权不参与合组，封面仍可独立预览且单图不安装缩略栏", async () => {
  const f = previewFixture(true, true);
  const cover = f.dom.window.document.querySelector(".post-cover-link");
  assert.equal(f.image("A").hasAttribute("data-image-preview"), false);
  cover.querySelector("img").click();
  await new Promise(setImmediate);
  assert.equal(f.calls[0].slides.length, 1);
  assert.equal(f.calls[0].trigger, cover);
  assert.equal(f.strips.length, 0);
  assert.equal(cover.href, "https://mochi.test/cover.jpg");
  f.dom.window.close();
});

await test("prose preserves table semantics and authored link behavior when enhanced twice", () => {
  const { document } = new JSDOM(
    `<html lang="zh-CN"><div class="prose">
    <table style="width:1200px"><caption>Quarter</caption><tr><th scope="col">Name</th></tr><tr><td colspan="2">Value</td></tr></table>
    <div class="halo-table-wrapper"><table><tr><td>Editor table</td></tr></table></div>
    <a href="https://example.org/docs" target="_self" rel="nofollow">External</a>
    <a href="/archives/local">Internal</a><a href="#heading">Heading</a>
    <a href="mailto:me@example.org">Email</a><a href="http://[invalid">Invalid</a>
    <a href="https://example.org/photo"><img alt="Photo" src="/photo.png"></a>
    </div></html>`,
    { url: "https://blog.example/archives/sample" },
  ).window;
  const root = document.querySelector(".prose");
  const table = root.querySelector("table");
  const link = root.querySelector("a");
  initProse(root);
  initProse(root);
  assert.equal(root.querySelectorAll(".prose-table").length, 2);
  assert.equal(root.querySelectorAll(".prose-table .prose-table").length, 0);
  assert.equal(root.querySelector(".prose-table table"), table);
  assert.equal(table.style.width, "1200px");
  assert.equal(table.querySelector("th").scope, "col");
  assert.equal(table.querySelector("td").colSpan, 2);
  assert.equal(table.parentElement.tabIndex, 0);
  assert.equal(root.querySelectorAll(".prose-external-icon").length, 1);
  assert.equal(link.target, "_self");
  assert.equal(link.rel, "nofollow");
  assert.equal(link.textContent, "External");
});

await test("image glow retains the original picture and ignores tiny or broken media", () => {
  const { window } = new JSDOM(
    `<img class="post-cover" src="/cover.webp" width="640" height="360"><div class="prose"><picture><source srcset="/wide.webp"><img src="/wide.png" alt="Wide" width="320" height="180"></picture><img src="/emoji.png" width="24" height="24"><img src="/broken.png"></div>`,
  );
  const cover = window.document.querySelector(".post-cover");
  Object.defineProperty(cover, "naturalWidth", { value: 1280 });
  initImageGlow(cover);
  cover.dispatchEvent(new window.Event("load"));
  initImageGlow(cover);
  assert.equal(cover.parentElement.className, "prose-image post-cover-frame");
  assert.equal(cover.parentElement.querySelectorAll("img").length, 1);
  assert.equal(cover.width, 640);
  assert.equal(cover.height, 360);
  const root = window.document.querySelector(".prose");
  const [image, emoji] = root.querySelectorAll("img");
  Object.defineProperty(image, "naturalWidth", { value: 640 });
  Object.defineProperty(emoji, "naturalWidth", { value: 128 });
  initProse(root);
  image.dispatchEvent(new window.Event("load"));
  emoji.dispatchEvent(new window.Event("load"));
  assert.equal(root.querySelectorAll(".prose-image").length, 1);
  assert.equal(root.querySelector(".prose-image picture img"), image);
  assert.equal(image.alt, "Wide");
  assert.equal(root.querySelector(".prose-image-glow").getAttribute("aria-hidden"), "true");
});
