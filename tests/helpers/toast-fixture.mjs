import { readFile } from "node:fs/promises";

import { initToasts } from "../../src/assets/js/toast.ts";

const shell = await readFile(new URL("../../src/modules/shell.html", import.meta.url), "utf8");
const markup = shell.match(/<div class="toast"[\s\S]*?<\/div>/)[0];

// jsdom has no top layer or layout. Model those browser boundaries; the real
// modal, clipping, navigation geometry and focus behavior are checked in Halo.
export function mountToasts(window, { reducedMotion = false } = {}) {
  const { document } = window;
  document.body.insertAdjacentHTML("beforeend", markup);
  const host = document.querySelector("[data-toast]");
  const message = host.querySelector("[data-toast-message]");
  const query = document.querySelector.bind(document);
  document.querySelector = (selector) =>
    query(selector === "dialog:modal" ? "dialog[data-test-modal][open]" : selector);
  host.showPopover = () => host.setAttribute("data-top-layer", "");
  host.hidePopover = () => host.removeAttribute("data-top-layer");
  window.matchMedia = () => ({ matches: reducedMotion });
  let measure;
  window.ResizeObserver = class {
    constructor(callback) {
      measure = callback;
    }
    observe() {}
  };
  let now = 0;
  let sequence = 0;
  const timers = new Map();
  const frames = new Map();
  window.setTimeout = (callback, delay) => {
    const id = ++sequence;
    timers.set(id, { callback, at: now + delay });
    return id;
  };
  window.clearTimeout = (id) => timers.delete(id);
  window.requestAnimationFrame = (callback) => {
    const id = ++sequence;
    frames.set(id, callback);
    return id;
  };
  window.cancelAnimationFrame = (id) => frames.delete(id);
  initToasts(document);
  return {
    host,
    message,
    measure: () => measure?.(),
    frame() {
      const callbacks = [...frames.values()];
      frames.clear();
      callbacks.forEach((callback) => callback());
    },
    advance(ms) {
      const end = now + ms;
      while (true) {
        const next = [...timers]
          .filter(([, value]) => value.at <= end)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        const [id, value] = next;
        timers.delete(id);
        now = value.at;
        value.callback();
      }
      now = end;
    },
  };
}
