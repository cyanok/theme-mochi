import { initCommentInputSize } from "./comment-input-size";
import { initContentImages } from "./content-images";
import { prepareMomentMedia } from "./moment-media";
import { formatMomentTime } from "./moment-time";
import { onPageMount } from "./page-lifecycle";
import { createSoundPlayer, soundConfirmationWindow } from "./sound";
import { showToast } from "./toast";

const playSound = createSoundPlayer();
const liked = new Set<string>();
const pending = new Set<string>();

function syncTimes(feed: HTMLElement) {
  const now = Date.now();
  feed.querySelectorAll<HTMLTimeElement>(".moment-timestamp").forEach((time) => {
    const label = formatMomentTime(
      time.dateTime,
      now,
      document.documentElement.lang || "zh-CN",
      time.dataset.justNow!,
    );
    if (label) time.textContent = label;
  });
}

function syncLikes(completed?: { name: string; count: number }) {
  document.querySelectorAll<HTMLButtonElement>(".moments-feed [data-upvote]").forEach((button) => {
    const name = button.dataset.upvote!;
    try {
      if (localStorage.getItem(`mochi.moment-upvote.${name}`)) liked.add(name);
    } catch {}
    button.disabled = false;
    button.setAttribute("aria-disabled", String(pending.has(name)));
    button.setAttribute("aria-busy", String(pending.has(name)));
    button.setAttribute("aria-pressed", String(liked.has(name)));
    if (liked.has(name))
      button.querySelector("[data-like-label]")!.textContent = button.dataset.liked ?? "";
    // A response can settle after the visitor has already reopened this list.
    if (completed?.name === name) {
      const count = button.querySelector("[data-like-count]")!;
      count.textContent = String(Math.max(Number(count.textContent), completed.count));
    }
  });
}

function watchMedia(feed: HTMLElement, signal: AbortSignal) {
  feed
    .querySelectorAll<HTMLMediaElement | HTMLImageElement>(
      ".moment-media img, .moment-media video, .moment-media audio",
    )
    .forEach((media) => {
      const failed = () => {
        media.closest("figure")!.querySelector<HTMLElement>("[data-media-error]")!.hidden = false;
        if (media instanceof HTMLImageElement) {
          media.hidden = true;
          const link = media.closest("a");
          if (link)
            link.textContent = document.documentElement.lang.startsWith("zh")
              ? "查看原图"
              : "Open original image";
        }
      };
      media.addEventListener("error", failed, { once: true, signal });
      if (media instanceof HTMLImageElement ? media.complete && !media.naturalWidth : media.error)
        failed();
    });
}

function toggleComments(button: HTMLButtonElement) {
  const region = document.getElementById(button.getAttribute("aria-controls")!)!;
  const open = button.getAttribute("aria-expanded") !== "true";
  button.setAttribute("aria-expanded", String(open));
  region.hidden = !open;
  const template = region.querySelector<HTMLTemplateElement>("template[data-comment-template]");
  if (!open || !template) return;
  const body = region.querySelector<HTMLElement>(".comment-body")!;
  body.append(template.content.cloneNode(true));
  initCommentInputSize(body);
  template.remove();
  // Activate only Halo's comment-tag output, kept inert until this thread is opened.
  body.querySelectorAll("script").forEach((original) => {
    const script = document.createElement("script");
    for (const attribute of original.attributes)
      script.setAttribute(attribute.name, attribute.value);
    script.textContent = original.textContent;
    original.replaceWith(script);
  });
}

function openLinkedThread(feed: HTMLElement) {
  const id = new URLSearchParams(location.search).get("thread");
  if (
    !id ||
    (!location.hash.startsWith("#comment-next-comment-") && location.hash !== "#comments-" + id)
  )
    return;
  const button = document.getElementById("comments-toggle-" + id);
  if (!(button instanceof HTMLButtonElement) || !feed.contains(button)) return;
  if (button.getAttribute("aria-expanded") !== "true") button.click();
  const region = document.getElementById("comments-" + id);
  if (
    !region
      ?.querySelector("comment-widget, comment-next")
      ?.shadowRoot?.getElementById(location.hash.slice(1))
  )
    region?.scrollIntoView({ block: "start" });
}

function mountMoments(feed: HTMLElement, signal: AbortSignal) {
  prepareMomentMedia(feed);
  feed
    .querySelectorAll<HTMLElement>(".moment-media")
    .forEach((root) => initContentImages(root, signal));
  syncTimes(feed);
  syncLikes();
  watchMedia(feed, signal);
  let dismissFeedback: (() => void) | undefined;

  async function upvote(button: HTMLButtonElement, event: MouseEvent) {
    const name = button.dataset.upvote!;
    if (pending.has(name)) return;
    if (liked.has(name)) {
      dismissFeedback = showToast(button.dataset.repeated ?? "", "success", button);
      return;
    }
    const count = Number(button.querySelector("[data-like-count]")!.textContent) + 1;
    pending.add(name);
    const started = performance.now();
    syncLikes();
    dismissFeedback?.();
    let completed: { name: string; count: number } | undefined;
    try {
      const response = await fetch("/apis/api.halo.run/v1alpha1/trackers/upvote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ group: "moment.halo.run", plural: "moments", name }),
      });
      if (!response.ok) throw new Error("Upvote failed");
      liked.add(name);
      completed = { name, count };
      try {
        localStorage.setItem(`mochi.moment-upvote.${name}`, "1");
      } catch {}
      if (signal.aborted) return;
      dismissFeedback = showToast(button.dataset.success ?? "", "success", button);
      if (event.isTrusted && performance.now() - started < soundConfirmationWindow)
        playSound("confirm");
    } catch {
      if (!signal.aborted) dismissFeedback = showToast(button.dataset.error ?? "", "error", button);
    } finally {
      pending.delete(name);
      syncLikes(completed);
    }
  }

  feed.addEventListener(
    "click",
    (event) => {
      if (!(event.target instanceof Element)) return;
      const like = event.target.closest<HTMLButtonElement>("[data-upvote]");
      if (like) void upvote(like, event);
      const comments = event.target.closest<HTMLButtonElement>("[data-toggle-comments]");
      if (comments) toggleComments(comments);
    },
    { signal },
  );
  const followLink = () => {
    let target: HTMLElement | null = null;
    try {
      target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    } catch {
      // An invalid fragment has no target in the list.
    }
    const previous = feed.querySelector("[data-moment-target]");
    if (previous !== target) previous?.removeAttribute("data-moment-target");
    // A Swup visit can set the hash before the new list exists.
    if (target?.matches(".moments-list > li") && feed.contains(target))
      target.setAttribute("data-moment-target", "");
    openLinkedThread(feed);
  };
  window.addEventListener("hashchange", followLink, { signal });
  signal.addEventListener("abort", () => dismissFeedback?.(), { once: true });
  followLink();
}

onPageMount((signal) => {
  const page = document.querySelector<HTMLElement>(".moments-page");
  if (!page) return;
  let results: AbortController | undefined;
  const mount = () => {
    results?.abort();
    results = new AbortController();
    mountMoments(page.querySelector<HTMLElement>(".moments-feed")!, results.signal);
  };
  mount();
  page.addEventListener("mochi:results-replaced", mount, { signal });
  signal.addEventListener("abort", () => results?.abort(), { once: true });
});
