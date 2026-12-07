import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";

import { JSDOM } from "jsdom";

const source = stripTypeScriptTypes(
  await readFile(new URL("../../src/assets/js/appearance.ts", import.meta.url), "utf8"),
)
  .replace(/^import .*;\n/gm, "")
  .replace("export function", "function");
const tick = () => new Promise(setImmediate);
function fixture({ supported = true, reduced = false, motion = "full" } = {}) {
  const dom = new JSDOM(
    '<html data-color-scheme="light"><body><button data-scheme-toggle data-dark-label="深色" data-light-label="浅色">切换</button></body></html>',
    { url: "https://mochi.test", runScripts: "outside-only" },
  );
  const { window } = dom;
  const root = window.document.documentElement;
  root.dataset.motion = motion;
  const transitions = [];
  const animations = [];
  const sounds = [];
  window.matchMedia = () => ({ matches: reduced, addEventListener() {} });
  root.animate = (...args) => animations.push(args);
  if (supported)
    window.document.startViewTransition = (update) => {
      const ready = Promise.withResolvers();
      const finished = Promise.withResolvers();
      const transition = {
        update,
        ready: ready.promise,
        finished: finished.promise,
        start: ready.resolve,
        finish: finished.resolve,
        skipped: false,
        skipTransition() {
          this.skipped = true;
          ready.reject(new Error("Skipped"));
          finished.resolve();
        },
      };
      transitions.push(transition);
      return transition;
    };
  window.sound = (sound) => sounds.push(sound);
  window.eval(`${source}\nwindow.appearance = initAppearance(window.sound);`);
  return { window, root, transitions, animations, sounds };
}

void test("明暗圆形过渡以点击位置展开，保留焦点和偏好；结束清理效果", async () => {
  const f = fixture();
  const button = f.window.document.querySelector("button");
  button.focus();
  button.dispatchEvent(new f.window.MouseEvent("click", { detail: 1, clientX: 120, clientY: 80 }));
  const transition = f.transitions[0];
  transition.update();
  transition.start();
  await tick();
  assert.equal(f.root.dataset.colorScheme, "dark");
  assert.equal(f.window.localStorage.getItem("mochi.color-scheme"), "dark");
  assert.equal(f.animations[0][0].clipPath[0], "circle(0px at 120px 80px)");
  assert.equal(f.animations[0][1].pseudoElement, "::view-transition-new(root)");
  assert.equal(f.window.document.activeElement, button);
  transition.finish();
  await tick();
  assert.equal(f.root.classList.contains("scheme-transition"), false);
  assert.deepEqual(f.sounds, ["lightoff"]);
  f.window.close();
});

void test("快速切换和跨标签偏好使旧动画失效，迟到更新不覆盖最终模式", async () => {
  const f = fixture();
  f.window.appearance.toggleScheme();
  f.window.appearance.toggleScheme();
  assert.equal(f.transitions[0].skipped, true);
  f.transitions[1].update();
  f.transitions[0].update();
  assert.equal(f.root.dataset.colorScheme, "light");
  f.window.appearance.toggleScheme();
  f.window.dispatchEvent(
    new f.window.StorageEvent("storage", { key: "mochi.color-scheme", newValue: "light" }),
  );
  f.transitions[2].update();
  await tick();
  assert.equal(f.root.dataset.colorScheme, "light");
  assert.equal(f.root.classList.contains("scheme-transition"), false);
  assert.deepEqual(f.sounds, []);
  f.window.close();
});

void test("键盘切换使用可见焦点位置，长页正文焦点在视口外时从视口中心展开", async () => {
  for (const top of [20, -2000]) {
    const f = fixture();
    const button = f.window.document.querySelector("button");
    button.getBoundingClientRect = () => ({ left: 20, top, width: 40, height: 40 });
    button.focus();
    f.window.appearance.toggleScheme();
    f.transitions[0].update();
    f.transitions[0].start();
    await tick();
    const point =
      top === 20 ? "40px 40px" : `${f.window.innerWidth / 2}px ${f.window.innerHeight / 2}px`;
    assert.equal(f.animations[0][0].clipPath[0], `circle(0px at ${point})`);
    assert.equal(f.window.document.activeElement, button);
    f.window.close();
  }
});

void test("减少动效和无 API 直接切换，初次挂载不播放动画", () => {
  for (const options of [{ supported: false }, { reduced: true }]) {
    const f = fixture(options);
    assert.equal(f.transitions.length, 0);
    f.window.appearance.toggleScheme();
    assert.equal(f.root.dataset.colorScheme, "dark");
    assert.equal(f.transitions.length, 0);
    assert.equal(f.animations.length, 0);
    f.window.close();
  }
});

void test("站长减少装饰动效时明暗立即切换，仍保存偏好并提供操作音效", () => {
  const f = fixture({ motion: "reduced" });
  f.window.appearance.toggleScheme();
  assert.equal(f.root.dataset.colorScheme, "dark");
  assert.equal(f.transitions.length, 0);
  assert.equal(f.window.localStorage.getItem("mochi.color-scheme"), "dark");
  assert.deepEqual(f.sounds, ["lightoff"]);
  f.window.close();
});

const preferences = (
  await readFile(new URL("../../src/partials/preferences.html", import.meta.url), "utf8")
).match(/<script[^>]*>([\s\S]*?)<\/script>/)[1];
const pickerSource = stripTypeScriptTypes(
  await readFile(new URL("../../src/assets/js/accent-picker.ts", import.meta.url), "utf8"),
)
  .replace(/^import .*;\n/gm, "")
  .replace("export function", "function");
const pickerMarkup = await readFile(
  new URL("../../src/modules/home-palette.html", import.meta.url),
  "utf8",
);
function preferenceFixture(values = {}, { saved, blocked = false } = {}) {
  const dom = new JSDOM("<html></html>", {
    url: "https://mochi.test",
    runScripts: "outside-only",
  });
  const sounds = [];
  dom.window.createSoundPlayer = () => (name) => sounds.push(name);
  if (saved !== undefined) dom.window.localStorage.setItem("mochi.accent-preset", saved);
  if (blocked)
    Object.defineProperty(dom.window, "localStorage", {
      get() {
        throw new dom.window.DOMException("Storage is unavailable", "SecurityError");
      },
    });
  const script = preferences.replace(
    /\/\*\[\[\$\{theme\.config\.(basic|post)\?\.(\w+)[\s\S]*?\]\]\*\/ ("[^"\n]*"|true)/g,
    (all, group, key, fallback) =>
      Object.hasOwn(values, key) ? JSON.stringify(values[key]) : fallback,
  );
  dom.window.eval(script);
  return { dom, root: dom.window.document.documentElement, sounds };
}
const rgb = (hex) => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
function luminance(channels) {
  const linear = channels.map((channel) => {
    const v = channel / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}
function contrast(a, b) {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
void test("新增偏好缺省为明暗蓝色，显式关闭网格及减少动效不被默认值覆盖", () => {
  const empty = preferenceFixture();
  assert.equal(empty.root.dataset.accentPreset, "mochi");
  assert.equal(empty.root.dataset.readingWidth, undefined);
  assert.equal(empty.root.dataset.readingSize, "standard");
  assert.equal(empty.root.dataset.accentPresetDark, "mochi");
  assert.equal(empty.root.style.getPropertyValue("--palette-light-bg"), "#ffffff");
  assert.equal(empty.root.style.getPropertyValue("--palette-light-grid"), "#f1f5f9");
  empty.dom.window.close();
  // 正文宽度已交回响应式布局，旧设置不再生成覆盖布局的属性。
  const custom = preferenceFixture({
    grid_background: false,
    motion: "reduced",
    body_width: "focused",
  });
  assert.equal(custom.root.dataset.readingWidth, undefined);
  assert.equal(custom.root.dataset.gridBackground, "false");
  assert.equal(custom.root.dataset.motion, "reduced");
  custom.dom.window.close();
});
function palette(root, mode) {
  return Object.fromEntries(
    [
      "bg",
      "panel",
      "soft",
      "grid",
      "faint",
      "accent",
      "focus",
      "hover",
      "solid",
      "on-solid",
      "solid-white",
    ].map((key) => [key, rgb(root.style.getPropertyValue(`--palette-${mode}-${key}`))]),
  );
}
function assertPalette(root, mode, context) {
  const colors = palette(root, mode);
  // Light presets preserve their chosen link colors, including the revised
  // yellow shared by display text, links and button fill. Small-text contrast
  // limits are documented; focus/native fixed-white controls retain 4.5.
  const literalLight =
    mode === "light" &&
    ["forest", "rose", "wheat", "sunset", "sakura"].includes(root.dataset.accentPreset);
  const softValue = root.style.getPropertyValue(`--palette-${mode}-accent-soft`);
  const alpha = parseInt(softValue.slice(7, 9), 16) / 255;
  for (const name of ["bg", "panel", "soft", "grid"]) {
    const surface = colors[name];
    // Decorative strokes must remain subordinate to content even for bright
    // warm presets/custom colors. Interactive focus still uses the accent.
    for (const [token, maximum] of [
      ["border", 1.35],
      ["grid-line", 1.2],
    ]) {
      const value = root.style.getPropertyValue(`--palette-${mode}-${token}`);
      const opacity = parseInt(value.slice(7, 9), 16) / 255;
      const stroke = rgb(value).map((v, i) => v * opacity + surface[i] * (1 - opacity));
      assert.ok(contrast(stroke, surface) <= maximum, `${context} ${mode} ${name} ${token}`);
    }
    const soft = rgb(softValue).map((v, i) => v * alpha + surface[i] * (1 - alpha));
    for (const background of [surface, soft]) {
      for (const state of literalLight ? ["focus"] : ["focus", "accent", "hover"])
        assert.ok(
          contrast(colors[state], background) >= 4.5,
          `${context} ${mode} ${name} ${state}`,
        );
    }
    for (const text of mode === "dark"
      ? ["#e2e8f0", "#cbd5e1", "#94a3b8"]
      : ["#0f172a", "#334155", "#475569"])
      assert.ok(contrast(rgb(text), surface) >= 4.5, `${context} ${mode} ${name} ${text}`);
    assert.ok(contrast(colors.faint, surface) >= 4.5, `${context} ${mode} ${name} faint`);
  }
  // White labels are the chosen button contract. Orange/green/gold preserve
  // their visible fills (3:1 floor); this is not a normal-text AA claim.
  const selection = mode === "light" ? root.dataset.accentPreset : root.dataset.accentPresetDark;
  const minimumButton = ["forest", "sunset", "wheat"].includes(selection) ? 3 : 4.5;
  assert.deepEqual(colors["on-solid"], [255, 255, 255]);
  const hover = Number(root.style.getPropertyValue(`--palette-${mode}-solid-hover-brightness`));
  for (const brightness of [1, hover]) {
    assert.ok(
      contrast(
        colors.solid.map((v) => Math.min(255, v * brightness)),
        colors["on-solid"],
      ) >= minimumButton,
      `${context} ${mode} button`,
    );
    assert.ok(
      contrast(
        colors["solid-white"].map((v) => Math.min(255, v * Math.max(1.08, brightness))),
        [255, 255, 255],
      ) >= 4.5,
      `${context} ${mode} fixed white foreground`,
    );
  }
  if (mode === "dark") {
    // Headers must retain a lighter tint, including custom black/white. The
    // shared contrast checks above bound brightness for subtitle readability.
    assert.ok(luminance(colors.grid) > luminance(colors.bg), `${context} dark header lift`);
    if (root.dataset.accentPresetDark !== "custom")
      assert.ok(contrast(colors.grid, colors.bg) >= 1.15, `${context} dark header separation`);
    assert.ok(luminance(colors.bg) < luminance(colors.panel));
    assert.ok(luminance(colors.panel) < luminance(colors.soft));
  } else {
    assert.deepEqual(colors.bg, [255, 255, 255]);
    assert.deepEqual(colors.panel, [255, 255, 255]);
  }
}
void test("自定义强调色与派生背景在明暗、浅底、悬停及白字按钮上保持可读性", () => {
  for (const color of [
    "#ffffff",
    "#000000",
    "#ffff00",
    "#ff0000",
    "#00ff00",
    "#0000ff",
    "#888888",
    "#123456",
  ]) {
    const f = preferenceFixture({
      accent_preset: "custom",
      accent_light: color,
      accent_dark: color,
    });
    for (const mode of ["light", "dark"]) assertPalette(f.root, mode, color);
    f.dom.window.close();
  }
});
void test("自定义颜色清空或非法值回到完整蓝色配色，不注入任意样式", () => {
  const defaults = preferenceFixture();
  for (const value of ["", "red", "#abcd", "#fff;display:none", "url(https://invalid)"]) {
    const f = preferenceFixture({
      accent_preset: "custom",
      accent_light: value,
      accent_dark: value,
    });
    assert.equal(f.root.getAttribute("style"), defaults.root.getAttribute("style"));
    f.dom.window.close();
  }
  defaults.dom.window.close();
});
void test("配套预设保持明暗层次、焦点与按钮配对，区分原色文字限制", () => {
  for (const preset of ["mochi", "purple", "forest", "rose", "wheat", "sunset", "sakura"]) {
    const f = preferenceFixture({ accent_preset: preset });
    for (const mode of ["light", "dark"]) assertPalette(f.root, mode, preset);
    f.dom.window.close();
  }
});
void test("晴空蓝和鸢尾紫均有明暗版本，同色与混搭互不覆盖", () => {
  const blue = preferenceFixture({ accent_preset: "mochi" });
  const purple = preferenceFixture({ accent_preset: "purple" });
  for (const mode of ["light", "dark"])
    assert.notDeepEqual(palette(blue.root, mode).accent, palette(purple.root, mode).accent);
  for (const [light, dark] of [
    [blue, purple],
    [purple, blue],
  ]) {
    const mixed = preferenceFixture({
      accent_preset: light.root.dataset.accentPreset,
      accent_preset_dark: dark.root.dataset.accentPreset,
    });
    assert.deepEqual(palette(mixed.root, "light"), palette(light.root, "light"));
    assert.deepEqual(palette(mixed.root, "dark"), palette(dark.root, "dark"));
    mixed.dom.window.close();
  }
  for (const f of [blue, purple]) f.dom.window.close();
});
void test("琥珀金、落日橙和蔷薇粉提供独立色系，黄粉混搭分别使用对应模式", () => {
  const fixtures = ["mochi", "rose", "wheat", "sunset", "sakura"].map((accent_preset) =>
    preferenceFixture({ accent_preset }),
  );
  for (const mode of ["light", "dark"])
    assert.equal(new Set(fixtures.map((f) => palette(f.root, mode).accent.join(","))).size, 5);
  for (const f of [fixtures[2], fixtures[3]])
    for (const mode of ["light", "dark"]) {
      const colors = palette(f.root, mode);
      assert.deepEqual(colors["on-solid"], [255, 255, 255], "按钮统一使用白字");
    }
  const mixed = preferenceFixture({ accent_preset: "wheat", accent_preset_dark: "sakura" });
  assert.deepEqual(palette(mixed.root, "light"), palette(fixtures[2].root, "light"));
  assert.deepEqual(palette(mixed.root, "dark"), palette(fixtures[4].root, "dark"));
  for (const f of [...fixtures, mixed]) f.dom.window.close();
});
void test("浅色标题链接与按钮统一主色，明暗按钮保持白字", () => {
  const hue = (channels) => {
    const [r, g, b] = channels;
    const high = Math.max(...channels),
      low = Math.min(...channels),
      span = high - low;
    return (
      ((high === r ? (g - b) / span : high === g ? 2 + (b - r) / span : 4 + (r - g) / span) * 60 +
        360) %
      360
    );
  };
  for (const [preset, seed] of Object.entries({
    sunset: "#ea580c",
    forest: "#16a34a",
    sakura: "#db2777",
    rose: "#dc2626",
    wheat: "#c28303",
  })) {
    const f = preferenceFixture({ accent_preset: preset });
    const lightFill = palette(f.root, "light").solid;
    const darkFill = palette(f.root, "dark").solid;
    assert.deepEqual(
      palette(f.root, "light").accent,
      rgb(seed),
      `${preset} 浅色强调色按已确认的方案显示`,
    );
    assert.deepEqual(lightFill, rgb(seed), `${preset} 按钮背景与浅色强调文字相同`);
    assert.deepEqual(darkFill, lightFill, `${preset} 明暗均为同色白字按钮`);
    if (preset === "wheat")
      assert.ok(
        contrast(palette(f.root, "light").accent, [255, 255, 255]) >= 3,
        "黄色大标题对比度",
      );
    for (const mode of ["light", "dark"]) {
      const difference = Math.abs(
        hue(mode === "light" ? palette(f.root, mode).accent : darkFill) - hue(rgb(seed)),
      );
      assert.ok(Math.min(difference, 360 - difference) < 2, `${preset} 保留基准色相`);
      assertPalette(f.root, mode, preset);
    }
    f.dom.window.close();
  }
});
void test("已存方案继续提供明暗配套，深色独立选择后不受浅色切换或隐藏自定义值影响", () => {
  for (const previous of [
    "mochi",
    "purple",
    "forest",
    "rose",
    "wheat",
    "sunset",
    "sakura",
    "custom",
  ]) {
    const values = { accent_preset: previous, accent_light: "#123456", accent_dark: "#abcdef" };
    const old = preferenceFixture(values);
    for (const follow of ["inherit", undefined]) {
      const inherited = preferenceFixture(
        follow ? { ...values, accent_preset_dark: follow } : values,
      );
      assert.equal(inherited.root.getAttribute("style"), old.root.getAttribute("style"));
      inherited.dom.window.close();
    }
    const separate = preferenceFixture({ ...values, accent_preset_dark: "rose" });
    const rose = preferenceFixture({ accent_preset: "rose" });
    assert.deepEqual(palette(separate.root, "light"), palette(old.root, "light"));
    assert.deepEqual(palette(separate.root, "dark"), palette(rose.root, "dark"));
    for (const f of [old, separate, rose]) f.dom.window.close();
  }
  const independent = preferenceFixture({
    accent_preset: "forest",
    accent_preset_dark: "custom",
    accent_dark: "#abcdef",
  });
  const custom = preferenceFixture({ accent_preset: "custom", accent_dark: "#abcdef" });
  assert.deepEqual(palette(independent.root, "dark"), palette(custom.root, "dark"));
  independent.dom.window.close();
  custom.dom.window.close();
});

void test("访客配色在首屏同时覆盖明暗方案，恢复默认保留站长独立自定义色", () => {
  const config = {
    accent_preset: "custom",
    accent_light: "#123456",
    accent_preset_dark: "custom",
    accent_dark: "#abcdef",
  };
  const original = preferenceFixture(config);
  const selected = preferenceFixture(config, { saved: "purple" });
  const purple = preferenceFixture({ accent_preset: "purple" });
  const { window } = selected.dom;
  assert.equal(selected.root.dataset.accentChoice, "purple");
  for (const mode of ["light", "dark"])
    assert.deepEqual(palette(selected.root, mode), palette(purple.root, mode));
  window.document.dispatchEvent(
    new window.CustomEvent("mochi:accent-change", { detail: "forest" }),
  );
  assert.equal(window.localStorage.getItem("mochi.accent-preset"), "forest");
  assert.equal(selected.root.dataset.accentPresetDark, "forest");
  window.document.dispatchEvent(
    new window.CustomEvent("mochi:accent-change", { detail: "default" }),
  );
  assert.equal(window.localStorage.getItem("mochi.accent-preset"), null);
  assert.equal(selected.root.dataset.accentChoice, "default");
  assert.equal(selected.root.getAttribute("style"), original.root.getAttribute("style"));
  for (const f of [original, selected, purple]) f.dom.window.close();
});

void test("无效配色回到站点默认，存储不可用时仍能在当前页面选择和恢复", () => {
  for (const saved of ["custom", "__proto__", "invalid"]) {
    const f = preferenceFixture({ accent_preset: "rose" }, { saved });
    assert.equal(f.root.dataset.accentChoice, "default");
    assert.equal(f.root.dataset.accentPreset, "rose");
    f.dom.window.close();
  }
  const f = preferenceFixture({ accent_preset: "wheat" }, { blocked: true });
  const { window } = f.dom;
  const change = (detail) =>
    window.document.dispatchEvent(new window.CustomEvent("mochi:accent-change", { detail }));
  change("sunset");
  assert.equal(f.root.dataset.accentChoice, "sunset");
  change("toString");
  assert.equal(f.root.dataset.accentChoice, "sunset");
  window.dispatchEvent(new window.PageTransitionEvent("pageshow", { persisted: true }));
  assert.equal(f.root.dataset.accentChoice, "sunset");
  change("default");
  assert.equal(f.root.dataset.accentPreset, "wheat");
  f.dom.window.close();
});

void test("跨标签页配色和缓存返回同步，不改变访客的明暗偏好", () => {
  const f = preferenceFixture({ accent_preset: "rose" });
  const { window } = f.dom;
  f.root.dataset.colorScheme = "dark";
  window.localStorage.setItem("mochi.color-scheme", "dark");
  window.localStorage.setItem("mochi.accent-preset", "sakura");
  window.dispatchEvent(
    new window.StorageEvent("storage", { key: "mochi.accent-preset", newValue: "sakura" }),
  );
  assert.equal(f.root.dataset.accentChoice, "sakura");
  window.localStorage.setItem("mochi.accent-preset", "forest");
  window.dispatchEvent(new window.PageTransitionEvent("pageshow", { persisted: true }));
  assert.equal(f.root.dataset.accentChoice, "forest");
  window.localStorage.removeItem("mochi.accent-preset");
  window.dispatchEvent(
    new window.StorageEvent("storage", { key: "mochi.accent-preset", newValue: null }),
  );
  assert.equal(f.root.dataset.accentPreset, "rose");
  assert.equal(f.root.dataset.colorScheme, "dark");
  assert.equal(window.localStorage.getItem("mochi.color-scheme"), "dark");
  f.dom.window.close();
});

void test("主页色板通过真实选项选择和回显，Esc回焦并支持外部关闭", () => {
  const f = preferenceFixture({}, { saved: "purple" });
  const { window } = f.dom;
  window.document.body.innerHTML = pickerMarkup + '<button id="outside">Outside</button>';
  window.eval(`${pickerSource}\ninitAccentPicker(document.querySelector('[data-accent-picker]'));`);
  const picker = window.document.querySelector("[data-accent-picker]");
  const toggle = picker.querySelector("button");
  const panel = picker.querySelector("fieldset");
  const choice = (value) => picker.querySelector(`input[value="${value}"]`);
  assert.equal(choice("purple").checked, true);
  toggle.click();
  assert.equal(toggle.getAttribute("aria-expanded"), "true");
  // Clicking a label first focuses its container before forwarding to its radio.
  // Keep that intermediate focus inside the picker so the click can complete.
  toggle.focus();
  panel.focus();
  assert.equal(panel.hidden, false);
  assert.equal(window.document.activeElement, panel);
  choice("forest").click();
  assert.equal(f.root.dataset.accentChoice, "forest");
  assert.equal(choice("forest").checked, true);
  assert.deepEqual(f.sounds, ["click"]);
  assert.equal(choice("purple").checked, false);
  assert.equal(panel.hidden, false);
  choice("forest").focus();
  choice("forest").dispatchEvent(
    new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
  );
  assert.equal(panel.hidden, true);
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  assert.equal(window.document.activeElement, toggle);
  toggle.click();
  choice("default").click();
  assert.equal(f.root.dataset.accentChoice, "default");
  assert.equal(window.localStorage.getItem("mochi.accent-preset"), null);
  choice("mochi").click();
  assert.equal(f.root.dataset.accentChoice, "mochi");
  assert.equal(window.localStorage.getItem("mochi.accent-preset"), "mochi");
  window.document.querySelector("#outside").click();
  assert.equal(panel.hidden, true);
  toggle.click();
  choice("mochi").focus();
  window.document.querySelector("#outside").focus();
  assert.equal(panel.hidden, true);
  f.dom.window.close();
});

void test("跟随站点保持选中并按明暗模式提供各自色点", async () => {
  const f = preferenceFixture({ accent_preset: "forest", accent_preset_dark: "rose" });
  const { window } = f.dom;
  window.document.body.innerHTML = pickerMarkup;
  window.eval(`${pickerSource}\ninitAccentPicker(document.querySelector('[data-accent-picker]'));`);
  const selected = () => window.document.querySelector("input:checked")?.value;
  assert.equal(selected(), "default");
  assert.equal(f.root.style.getPropertyValue("--site-light-swatch"), "#16a34a");
  f.root.dataset.colorScheme = "dark";
  await new Promise((resolve) => window.queueMicrotask(resolve));
  assert.equal(selected(), "default");
  assert.equal(f.root.style.getPropertyValue("--site-dark-swatch"), "#f87171");
  assert.equal(window.localStorage.getItem("mochi.accent-preset"), null);
  f.dom.window.close();
});

void test("自定义站点色展示真实当前色，空自定义色按现有蓝色回退选中", () => {
  for (const value of ["#123456", ""]) {
    const f = preferenceFixture({ accent_preset: "custom", accent_light: value });
    const { window } = f.dom;
    window.document.body.innerHTML = pickerMarkup;
    window.eval(
      `${pickerSource}\ninitAccentPicker(document.querySelector('[data-accent-picker]'));`,
    );
    const follow = window.document.querySelector('input[value="default"]');
    assert.equal(follow.checked, true);
    assert.equal(f.root.style.getPropertyValue("--site-light-swatch"), value || "#2563eb");
    window.document.querySelector('input[value="purple"]').click();
    assert.equal(follow.checked, false);
    follow.click();
    assert.equal(f.root.dataset.accentPreset, value ? "custom" : "mochi");
    f.dom.window.close();
  }
});
