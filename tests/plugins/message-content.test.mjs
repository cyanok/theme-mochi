import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import vm from "node:vm";

import { JSDOM } from "jsdom";

import { createMessageRenderer } from "../../src/assets/js/message-content.ts";

function fixture() {
  const dom = new JSDOM("<!doctype html><article><div class='halo-richtext'></div></article>", {
    url: "https://mochi.test/message",
  });
  const render = createMessageRenderer(dom.window, "预览图片");
  const content = dom.window.document.querySelector(".halo-richtext");
  return { dom, content, render: (html) => content.replaceChildren(render(html)) };
}

void test("便签清洗拒绝脚本、事件、嵌入元素及伪造的主题控制属性", () => {
  const f = fixture();
  f.render(`<script>alert(1)</script><iframe src="https://evil.test"></iframe>
    <svg onload="alert(1)"><a href="javascript:alert(1)">bad</a></svg>
    <form><input name="location"></form><halo-lottie src="https://evil.test/a.json"></halo-lottie>
    <p id="message-comments" class="comment-next-snippet-trigger" style="position:fixed"
       data-message-preview data-comment-next-snippet-ignore onclick="alert(1)">安全正文</p>
    <img src="/ok.png" onerror="alert(1)" class="message-image-close comment-next-snippet-trigger">`);
  assert.equal(f.content.querySelector("script,iframe,svg,form,input,halo-lottie"), null);
  for (const element of f.content.querySelectorAll("*")) {
    for (const name of element.getAttributeNames()) {
      assert.equal(/^on|^id$|^style$/.test(name), false);
    }
  }
  assert.equal(
    f.content.querySelector(".comment-next-snippet-trigger,[data-comment-next-snippet-ignore]"),
    null,
  );
  assert.equal(f.content.querySelector("p").textContent, "安全正文");
  f.dom.window.close();
});

void test("链接与图片限制 URL 协议，相对地址可用，图片不接受 data URI", () => {
  const f = fixture();
  f.render(`<p><a href="javascript:alert(1)">bad</a><a href="data:text/html,x">data</a>
    <a href="/about">本地</a><a href="mailto:a@example.com">邮件</a></p>
    <img src="data:image/svg+xml,x" alt="blocked"><img src="ftp://evil.test/a.png" alt="ftp">
    <img src="//mochi.test/ok.png" alt="可用"><img src="java&#x0a;script:alert(1)" alt="js">`);
  assert.deepEqual(
    [...f.content.querySelectorAll("a[href]")].map((a) => a.getAttribute("href")),
    ["/about", "mailto:a@example.com"],
  );
  assert.equal(f.content.querySelectorAll("img").length, 1);
  assert.equal(f.content.querySelector("img").getAttribute("src"), "//mochi.test/ok.png");
  assert.equal(f.content.querySelector("a[href]").rel, "noopener noreferrer nofollow ugc");
  f.dom.window.close();
});

void test("普通 DOM 段落保留原文、图文顺序与代码，支持原生选区读取", () => {
  const f = fixture();
  f.render(
    "首段<strong>强调</strong><div>第二段<br>换行</div><blockquote><p>引用</p></blockquote><pre><code>&lt;img onerror=bad&gt;</code></pre>尾段",
  );
  assert.deepEqual(
    [...f.content.children].map((e) => [e.tagName, e.textContent]),
    [
      ["P", "首段强调"],
      ["P", "第二段换行"],
      ["BLOCKQUOTE", "引用"],
      ["PRE", "<img onerror=bad>"],
      ["P", "尾段"],
    ],
  );
  const range = f.dom.window.document.createRange();
  range.selectNodeContents(f.content.firstElementChild);
  assert.equal(range.toString(), "首段强调");
  assert.equal(f.content.firstElementChild.getRootNode(), f.dom.window.document);
  assert.equal(f.content.querySelector("img"), null);
  f.dom.window.close();
});

void test("图片保留有效宽高用于加载前占位，表情保持小尺寸，已有图片链接仍是链接", () => {
  const f = fixture();
  f.render(
    '<p>之前<img src="/photo.png" width="640" height="480" title="comment-next-image:%E7%85%A7%E7%89%87">之后<img src="/face.png" width="24" height="24"><a href="/original"><img src="/linked.png" width="200"></a></p>',
  );
  const [photo, emote, linked] = f.content.querySelectorAll("img");
  assert.equal(photo.width, 640);
  assert.equal(photo.height, 480);
  assert.equal(photo.className, "message-image");
  assert.equal(photo.title, "照片");
  assert.equal(photo.getAttribute("role"), "button");
  assert.equal(emote.className, "message-emote");
  assert.equal(emote.width, 24);
  assert.equal(emote.hasAttribute("data-message-preview"), false);
  assert.equal(emote.hasAttribute("tabindex"), false);
  assert.equal(linked.hasAttribute("data-message-preview"), false);
  assert.equal(f.content.textContent, "之前之后");
  f.dom.window.close();
});

void test("宽高上限按比例缩小，无效或不完整尺寸不会制造占位比例", () => {
  const f = fixture();
  f.render(
    '<img src="/large.jpg" width="8000" height="6000"><img src="/width.jpg" width="640"><img src="/height.jpg" height="480"><img src="/bad.jpg" width="Infinity" height="-2"><img src="/fraction.jpg" width="0.2" height="0.5">',
  );
  const [large, width, height, bad, fraction] = f.content.querySelectorAll("img");
  assert.equal(large.width, 4096);
  assert.equal(large.height, 3072);
  assert.equal(width.width, 640);
  assert.equal(width.hasAttribute("height"), false);
  for (const image of [height, bad, fraction]) {
    assert.equal(image.hasAttribute("width"), false);
    assert.equal(image.hasAttribute("height"), false);
  }
  f.dom.window.close();
});

void test("保留已存储的 Lottie 元数据与非方形尺寸，不把不可信自定义元素带入文档", () => {
  const f = fixture();
  f.render(
    '<p><img src="/emotes/face.json" width="64" height="32" title="comment-next-lottie:autoplay=true&amp;loop=true"></p>',
  );
  const image = f.content.querySelector("img");
  assert.equal(image.title, "comment-next-lottie:autoplay=true&loop=true");
  assert.equal(image.hasAttribute("data-message-preview"), false);
  assert.equal(image.width, 64);
  assert.equal(image.height, 32, "插件升级 Lottie 节点时需要原始宽高计算比例");
  f.dom.window.close();
});

void test("失败图片仍可用键盘打开预览、读取错误及原图入口，关闭后恢复焦点", async () => {
  const dom = new JSDOM(
    `<!doctype html><article>
    <img src="/missing.png" alt="示例" data-message-preview tabindex="0">
    <dialog data-message-image-dialog><button data-message-image-close>关闭</button>
      <img data-message-image-preview><p data-message-image-error hidden>图片未能加载</p>
      <a data-message-image-original>打开原图</a>
    </dialog></article>`,
    { url: "https://mochi.test/message" },
  );
  const { window } = dom;
  const { document } = window;
  const root = document.querySelector("article");
  const image = root.querySelector("img");
  const dialog = root.querySelector("dialog");
  // jsdom has no native dialog implementation; keep production event and error handling intact.
  dialog.showModal = () => dialog.setAttribute("open", "");
  dialog.close = () => {
    dialog.removeAttribute("open");
    dialog.dispatchEvent(new window.Event("close"));
  };
  const source = stripTypeScriptTypes(
    await readFile(new URL("../../src/assets/js/message-images.ts", import.meta.url), "utf8"),
  ).replaceAll("export function", "function");
  const init = vm.runInNewContext(`${source}\ninitMessageImages`, {
    window,
    document,
    HTMLImageElement: window.HTMLImageElement,
  });
  const page = new window.AbortController();
  init(root, page.signal);
  image.focus();
  assert.equal(image.naturalWidth, 0);
  image.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  assert.equal(dialog.open, true);
  assert.equal(document.documentElement.classList.contains("message-image-open"), true);
  const preview = dialog.querySelector("img");
  preview.dispatchEvent(new window.Event("error"));
  assert.equal(preview.hidden, true);
  assert.equal(dialog.querySelector("p").hidden, false);
  assert.equal(dialog.querySelector("a").href, image.src);
  dialog.querySelector("button").click();
  assert.equal(dialog.open, false);
  assert.equal(document.activeElement, image);
  assert.equal(document.documentElement.classList.contains("message-image-open"), false);
  image.click();
  assert.equal(dialog.open, true);
  page.abort();
  assert.equal(dialog.open, false);
  assert.equal(document.documentElement.classList.contains("message-image-open"), false);
  dom.window.close();
});
