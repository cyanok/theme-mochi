import assert from "node:assert/strict";
import { mock, test } from "node:test";

import { JSDOM } from "jsdom";

const dom = new JSDOM(
  '<html><body><form id="home"><div class="mochi-settings-section"></div><div id="mount"></div></form></body></html>',
);
for (const key of ["window", "document", "Element", "SVGElement"])
  globalThis[key] = dom.window[key];
const { createApp, nextTick } = await import("vue");
const { consoleApiClient } = await import("@halo-dev/api-client");
const { default: SettingsAccent, savedAccent } =
  await import("../../ui-plugin/src/settings-accent.ts");
const api = consoleApiClient.theme.theme;
const flush = async () => {
  await new Promise((resolve) => setImmediate(resolve));
  await nextTick();
};
const style = () => document.querySelector("[data-mochi-settings-accent]");

await test("读取已保存配色，重新进入页签重新读取；不生成输入或遗留样式", async () => {
  let preset = "purple";
  let calls = 0;
  mock.method(api, "fetchThemeJsonConfig", async (request) => {
    assert.equal(request.name, "theme-mochi");
    calls++;
    return { data: { basic: { accent_preset: preset } } };
  });
  for (const [value, expected] of [
    ["purple", "#7c3aed"],
    ["forest", "#16a34a"],
  ]) {
    preset = value;
    const app = createApp(SettingsAccent, { group: "home" });
    app.mount("#mount");
    await flush();
    assert.match(style().textContent, new RegExp(expected));
    assert.match(style().textContent, /form\[id="home"\]:has\(> \.mochi-settings-section\)/);
    assert.equal(document.querySelectorAll("input").length, 0);
    app.unmount();
    assert.equal(style(), null);
  }
  assert.equal(calls, 2);
});

await test("只接受已知配色或六位 HEX，非法 CSS 和空值使用默认蓝色", () => {
  assert.equal(savedAccent({ accent_preset: "custom", accent_light: "#087F8C" }), "#087F8C");
  for (const value of [
    undefined,
    {},
    { accent_preset: "toString" },
    { accent_preset: "custom", accent_light: "red; } body { display:none" },
    { accent_preset: "custom", accent_light: "" },
  ]) {
    assert.equal(savedAccent(value), "#2563eb");
  }
});

await test("请求失败保留默认色，卸载中止请求且迟到结果不写入新页面", async () => {
  mock.method(api, "fetchThemeJsonConfig", async () => {
    throw new Error("offline");
  });
  let app = createApp(SettingsAccent, { group: "home" });
  app.mount("#mount");
  await flush();
  assert.match(style().textContent, /#2563eb/);
  app.unmount();
  let finish;
  let signal;
  mock.method(api, "fetchThemeJsonConfig", (_request, options) => {
    signal = options.signal;
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  app = createApp(SettingsAccent, { group: "footer" });
  app.mount("#mount");
  app.unmount();
  assert.equal(signal.aborted, true);
  finish({ data: { basic: { accent_preset: "purple" } } });
  await flush();
  assert.equal(style(), null);
});

await test("不在非约定页签或全局实时预览页发送请求和生成规则", async () => {
  let calls = 0;
  mock.method(api, "fetchThemeJsonConfig", async () => {
    calls++;
    return { data: {} };
  });
  for (const group of ["basic", 'home"] { color: red; }']) {
    const app = createApp(SettingsAccent, { group });
    app.mount("#mount");
    await flush();
    assert.equal(style(), null);
    app.unmount();
  }
  assert.equal(calls, 0);
});

mock.restoreAll();
dom.window.close();
