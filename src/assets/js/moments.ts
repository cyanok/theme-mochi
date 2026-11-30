import "../css/pages/moments.css";
import { initCommentInputSize } from "./comment-input-size";
import { initContentImages } from "./content-images";
import { prepareMomentMedia } from "./moment-media";
import { formatMomentTime } from "./moment-time";
import { createSoundPlayer, soundConfirmationWindow } from "./sound";
import { showToast } from "./toast";

prepareMomentMedia();
document.querySelectorAll<HTMLElement>(".moment-media").forEach(initContentImages);
const playSound = createSoundPlayer();
const liked = new Set<string>();
const pending = new Set<string>();
let dismissLikeFeedback: (() => void) | undefined;
function syncTimes() {
  const now = Date.now();
  document.querySelectorAll<HTMLTimeElement>(".moment-timestamp").forEach((time) => {
    const label = formatMomentTime(
      time.dateTime,
      now,
      document.documentElement.lang || "zh-CN",
      time.dataset.justNow!,
    );
    if (label) time.textContent = label;
  });
}
syncTimes();
function syncLikes() {
  document.querySelectorAll<HTMLButtonElement>("[data-upvote]").forEach((button) => {
    const name = button.dataset.upvote!;
    try {
      if (localStorage.getItem(`mochi.moment-upvote.${name}`)) liked.add(name);
    } catch {}
    button.disabled = false;
    button.setAttribute("aria-disabled", String(pending.has(name)));
    button.setAttribute("aria-busy", String(pending.has(name)));
    button.setAttribute("aria-pressed", String(liked.has(name)));
    if (!liked.has(name)) return;
    button.querySelector("[data-like-label]")!.textContent = button.dataset.liked ?? "";
  });
}
syncLikes();
function watchMedia() {
  document
    .querySelectorAll<HTMLMediaElement | HTMLImageElement>(
      ".moment-media img, .moment-media video, .moment-media audio",
    )
    .forEach((media) => {
      if (media.dataset.observed) return;
      media.dataset.observed = "true";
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
      media.addEventListener("error", failed, { once: true });
      if (media instanceof HTMLImageElement ? media.complete && !media.naturalWidth : media.error)
        failed();
    });
}
watchMedia();
document.addEventListener("click", async (event) => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest<HTMLButtonElement>("[data-upvote]");
  if (!button) return;
  const name = button.dataset.upvote!;
  if (pending.has(name)) return;
  if (liked.has(name)) {
    showToast(button.dataset.repeated ?? "", "success", button);
    return;
  }
  pending.add(name);
  const started = performance.now();
  syncLikes();
  dismissLikeFeedback?.();
  try {
    const response = await fetch("/apis/api.halo.run/v1alpha1/trackers/upvote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ group: "moment.halo.run", plural: "moments", name }),
    });
    if (!response.ok) throw new Error("Upvote failed");
    liked.add(name);
    try {
      localStorage.setItem(`mochi.moment-upvote.${name}`, "1");
    } catch {}
    const count = button.querySelector("[data-like-count]")!;
    count.textContent = String(Number(count.textContent) + 1);
    showToast(button.dataset.success ?? "", "success", button);
    if (event.isTrusted && performance.now() - started < soundConfirmationWindow)
      playSound("confirm");
  } catch {
    dismissLikeFeedback = showToast(button.dataset.error ?? "", "error", button);
  } finally {
    pending.delete(name);
    syncLikes();
  }
});

document.addEventListener("click", (event) => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest<HTMLButtonElement>("[data-toggle-comments]");
  if (!button) return;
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
});

function openLinkedThread() {
  const id = new URLSearchParams(location.search).get("thread");
  if (
    !id ||
    (!location.hash.startsWith("#comment-next-comment-") && location.hash !== "#comments-" + id)
  )
    return;
  const button = document.getElementById("comments-toggle-" + id);
  if (!(button instanceof HTMLButtonElement)) return;
  if (button.getAttribute("aria-expanded") !== "true") button.click();
  const region = document.getElementById("comments-" + id);
  if (
    !region
      ?.querySelector("comment-widget, comment-next")
      ?.shadowRoot?.getElementById(location.hash.slice(1))
  )
    region?.scrollIntoView({ block: "start" });
}
openLinkedThread();
window.addEventListener("hashchange", openLinkedThread);
