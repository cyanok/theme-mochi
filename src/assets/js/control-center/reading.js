import { showToast } from "../toast";
import { icon } from "./icons.js";
import { t } from "./labels.js";
import { q, qa, state, update, storageKey, localPath } from "./library.js";
import { readingDelay, visibleReading } from "./reading-policy.js";

const root = document.documentElement;
export const prose = q("#article-content");
const article = q("[data-reader-post]");
export const postId = article?.dataset.readerPost;
export const sizes = { small: t("small"), standard: t("standard"), large: t("large") };
const siteSize = root.dataset.readingSize === "comfortable" ? "large" : root.dataset.readingSize;
export const selectedSize = () =>
  Object.hasOwn(sizes, state().size)
    ? state().size
    : Object.hasOwn(sizes, siteSize)
      ? siteSize
      : "standard";
const guideY = () => Math.min(145, Math.round(innerHeight * 0.22));
const headings = () => qa("h2,h3,h4,h5,h6", prose);
const absolute = (element) => scrollY + element.getBoundingClientRect().top;
const clamp = (n) => Math.max(0, Math.min(1, n));

function nearbyParagraph() {
  return (
    prose &&
    qa("p,h2,h3,h4,li,pre,blockquote,figure", prose).find((el) => {
      const rect = el.getBoundingClientRect();
      return rect.bottom > guideY() && rect.top < innerHeight;
    })
  );
}
export function applySize(key, hold = true) {
  const marker = hold && nearbyParagraph();
  const before = marker && marker.getBoundingClientRect().top;
  root.dataset.readingSize = key;
  if (marker)
    window.scrollBy({ top: marker.getBoundingClientRect().top - before, behavior: "instant" });
}
export function setSize(key, button) {
  const ok = update((s) => {
    s.size = key;
  });
  applySize(key);
  if (!ok) showToast(t("sizeOnly"), "success", button);
}
function position() {
  const box = prose.getBoundingClientRect(),
    y = guideY(),
    list = headings();
  const i = list.findLastIndex((h) => h.getBoundingClientRect().top <= y + 2);
  const top = list[i]?.getBoundingClientRect().top ?? box.top;
  const end = list[i + 1]?.getBoundingClientRect().top ?? box.bottom;
  return {
    heading: list[i]?.textContent.trim() || "",
    anchor: list[i]?.id || "",
    offset: clamp((y - top) / Math.max(1, end - top)),
    ratio: clamp((y - box.top) / Math.max(1, box.height)),
  };
}
export function canResume(row) {
  return !!row && !row.done && Number.isFinite(row.ratio) && row.ratio > 0.015;
}
export function progressText(row) {
  if (row.done) return t("finished");
  if (!Number.isFinite(row.ratio)) return t("unknown");
  return row.ratio <= 0.015
    ? t("beginning")
    : t("percentRead", Math.min(99, Math.round(row.ratio * 100)));
}
export function restore(row) {
  if (!prose || !row) return;
  const list = headings();
  let h = list.find(
    (el) => row.anchor && el.id === row.anchor && el.textContent.trim() === row.heading,
  );
  if (!h && row.heading) h = list.find((el) => el.textContent.trim() === row.heading);
  const top = h ? absolute(h) : absolute(prose);
  const next = h && list[list.indexOf(h) + 1];
  const end = next ? absolute(next) : absolute(prose) + prose.offsetHeight;
  const fraction = h ? row.offset : row.ratio;
  window.scrollTo({
    top: Math.max(0, top + clamp(fraction || 0) * (end - top) - guideY()),
    behavior: "instant",
  });
  const target = h || prose;
  target.setAttribute("tabindex", "-1");
  target.focus({ preventScroll: true });
}
function footer(post) {
  const actions = q("[data-post-actions]");
  if (!actions) return;
  const bookmark = document.createElement("button");
  bookmark.className = "post-action mc-bookmark";
  bookmark.type = "button";
  function sync() {
    const on = state().saved.some((row) => row.id === post.id);
    bookmark.setAttribute("aria-pressed", String(on));
    bookmark.setAttribute("aria-label", on ? t("unbookmark") : t("bookmarkArticle"));
    bookmark.title = on ? t("unbookmark") : t("bookmarkArticle");
    bookmark.innerHTML =
      icon(on ? "bookmark-fill" : "bookmark-line") +
      "<span>" +
      (on ? t("bookmarked") : t("bookmark")) +
      "</span>";
  }
  bookmark.addEventListener("click", () => {
    const on = state().saved.some((row) => row.id === post.id);
    const ok = update((s) => {
      s.saved = s.saved.filter((row) => row.id !== post.id);
      if (!on)
        s.saved.unshift({ id: post.id, title: post.title, path: post.path, when: Date.now() });
    });
    sync();
    showToast(ok ? (on ? t("removed") : t("added")) : t("unsaved"), "success", bookmark);
  });
  actions.prepend(bookmark);
  sync();
  document.addEventListener("mc:library", sync);
  addEventListener("pageshow", sync);
  addEventListener("storage", sync);
}
export async function initReading() {
  applySize(selectedSize(), false);
  addEventListener("storage", (e) => {
    if (e.key === null || e.key === storageKey) applySize(selectedSize());
  });
  if (!prose || !postId) return;
  const resumeOnLoad = location.hash === "#mochi-resume";
  let moved = false;
  const cancel = () => {
    moved = true;
  };
  if (resumeOnLoad) {
    addEventListener("wheel", cancel, { once: true, passive: true });
    addEventListener("touchstart", cancel, { once: true, passive: true });
  }
  const path = localPath(article.dataset.readerPath);
  if (!path) return;
  const post = { id: postId, path, title: q("h1", article).textContent.trim() };
  const dwell = readingDelay(prose.textContent);
  footer(post);
  if (resumeOnLoad) {
    await document.fonts.ready;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    if (!moved) restore(state().visits.find((row) => row.id === post.id));
    history.replaceState(history.state, "", location.pathname + location.search);
    removeEventListener("wheel", cancel);
    removeEventListener("touchstart", cancel);
  }
  let elapsed = 0,
    lastTick = performance.now(),
    previous = "",
    seenBody = false;
  function sample() {
    const now = performance.now(),
      dt = Math.min(now - lastTick, 1100);
    lastTick = now;
    if (
      document.visibilityState !== "visible" ||
      state().paused ||
      q("#mc-center[open], dialog:modal")
    )
      return;
    const rect = prose.getBoundingClientRect();
    const visible = visibleReading(rect, innerHeight, guideY(), seenBody);
    if (!visible) return;
    elapsed += dt;
    const { atEnd } = visible;
    if (!atEnd) seenBody = true;
    if (elapsed < dwell) return;
    const pos = position();
    const old = state().visits.find((row) => row.id === post.id);
    const done = atEnd || (old?.done === true && pos.ratio < 0.02);
    const signature = [pos.anchor, pos.ratio.toFixed(3), done].join("|");
    if (previous === signature) return;
    previous = signature;
    const row = { id: post.id, path: post.path, title: post.title, when: Date.now(), ...pos, done };
    update((s) => {
      s.visits = [row, ...s.visits.filter((v) => v.id !== post.id)].slice(0, 30);
    });
  }
  const resetClock = () => {
    lastTick = performance.now();
  };
  document.addEventListener("visibilitychange", resetClock);
  addEventListener("pageshow", resetClock);
  setInterval(sample, 600);
  document.addEventListener("mc:before-open", sample);
  document.addEventListener("mc:reset-reading", () => {
    resetClock();
    elapsed = 0;
    previous = "";
    seenBody = false;
  });
  addEventListener("pagehide", sample);
}
