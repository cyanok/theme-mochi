import assert from "node:assert/strict";
import { test } from "node:test";

import { JSDOM } from "jsdom";

import { showToast } from "../../src/assets/js/toast.ts";
import { mountToasts } from "../helpers/toast-fixture.mjs";

function fixture(options) {
  const dom = new JSDOM(
    "<header data-site-header></header><button>Copy</button><dialog data-test-modal><button>Submit</button></dialog>",
  );
  const { window } = dom;
  const header = window.document.querySelector("header");
  let bottom = 72;
  header.getBoundingClientRect = () => ({ bottom });
  const toast = mountToasts(window, options);
  const button = window.document.querySelector("button");
  button.focus();
  return {
    dom,
    window,
    button,
    ...toast,
    resize(value) {
      bottom = value;
      toast.measure();
    },
  };
}

void test("Toast 单条替换、文本安全、重复续时不重新播报，并自动淡出", async () => {
  const f = fixture();
  const updates = [];
  new f.window.MutationObserver((records) => updates.push(...records)).observe(f.message, {
    childList: true,
  });
  const dismissOld = showToast("<b>已复制</b>", "success", f.button);
  f.frame();
  await Promise.resolve();
  assert.equal(f.message.textContent, "<b>已复制</b>");
  assert.equal(f.message.children.length, 0);
  assert.equal(f.window.document.activeElement, f.button);
  assert.equal(f.host.hidden, false);
  f.advance(3000);
  showToast("<b>已复制</b>", "success", f.button);
  f.frame();
  await Promise.resolve();
  assert.equal(updates.length, 1, "相同结果只播报一次");
  dismissOld();
  f.advance(1000);
  assert.equal(f.host.hidden, false, "旧操作不能关闭新结果");
  showToast("失败，请重试", "error", f.button);
  f.frame();
  assert.equal(f.window.document.querySelectorAll("[data-toast]").length, 1);
  assert.equal(f.host.dataset.kind, "error");
  assert.equal(f.message.textContent, "失败，请重试");
  f.advance(6000);
  assert.equal(f.host.classList.contains("is-visible"), false);
  f.advance(150);
  assert.equal(f.host.hidden, true);
  assert.equal(f.message.textContent, "");
  f.dom.window.close();
});

void test("首次绘制前连续结果保留最新一条，减少动效与离页立即清理", () => {
  const f = fixture({ reducedMotion: true });
  showToast("已复制", "success", f.button);
  showToast("已复制", "success", f.button);
  f.frame();
  assert.equal(f.message.textContent, "已复制");
  f.advance(3500);
  assert.equal(f.host.hidden, true);
  showToast("失败", "error", f.button);
  f.window.dispatchEvent(new f.window.Event("pagehide"));
  f.frame();
  assert.equal(f.host.hidden, true);
  assert.equal(f.message.textContent, "");
  f.dom.window.close();
});

void test("Toast 跟随导航几何，移入原生弹窗避免 inert，关闭后回到页面且不抢焦点", async () => {
  const f = fixture();
  assert.equal(
    f.window.document.documentElement.style.getPropertyValue("--site-header-bottom"),
    "72px",
  );
  f.resize(65);
  assert.equal(
    f.window.document.documentElement.style.getPropertyValue("--site-header-bottom"),
    "65px",
  );
  showToast("已复制", "success", f.button);
  f.frame();
  const dialog = f.window.document.querySelector("dialog");
  const submit = dialog.querySelector("button");
  dialog.open = true;
  submit.focus();
  await Promise.resolve();
  assert.equal(f.host.parentElement, dialog);
  assert.equal(f.host.hasAttribute("data-top-layer"), true);
  assert.equal(f.window.document.activeElement, submit);
  showToast("申请已提交，等待审核", "success", submit);
  f.frame();
  assert.equal(f.message.getAttribute("aria-live"), "polite");
  assert.equal(f.message.textContent, "申请已提交，等待审核");
  dialog.open = false;
  f.button.focus();
  await Promise.resolve();
  assert.equal(f.host.parentElement, f.window.document.body);
  assert.equal(f.window.document.activeElement, f.button);
  f.dom.window.close();
});
