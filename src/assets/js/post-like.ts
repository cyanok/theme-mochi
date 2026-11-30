import { createSoundPlayer, soundConfirmationWindow } from "./sound";
import { showToast } from "./toast";

/** Halo records an upvote; local storage only prevents repeats in this browser. */
export function initPostLike(root: HTMLElement) {
  const button = root.querySelector<HTMLButtonElement>("[data-post-like]");
  if (!button) return;
  const playSound = createSoundPlayer();
  const count = button.querySelector<HTMLElement>("[data-post-like-count]")!;
  let dismissFeedback: (() => void) | undefined;
  const key = `mochi.post-upvote.${button.dataset.name}`;
  let liked = false;
  let pending = false;
  try {
    liked = localStorage.getItem(key) === "1";
  } catch {}
  function sync() {
    button!.disabled = false;
    button!.setAttribute("aria-disabled", String(pending));
    button!.setAttribute("aria-pressed", String(liked));
    button!.setAttribute("aria-busy", String(pending));
    button!.setAttribute(
      "aria-label",
      `${liked ? button!.dataset.liked : button!.dataset.label} ${count.hidden ? "" : count.textContent}`,
    );
    button!.title = (liked ? button!.dataset.liked : button!.dataset.label) ?? "";
  }
  sync();
  button.addEventListener("click", async (event) => {
    if (pending) return;
    if (liked) {
      showToast(button.dataset.repeated ?? "", "success", button);
      return;
    }
    pending = true;
    const started = performance.now();
    dismissFeedback?.();
    sync();
    try {
      const response = await fetch("/apis/api.halo.run/v1alpha1/trackers/upvote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          group: "content.halo.run",
          plural: "posts",
          name: button.dataset.name,
        }),
      });
      if (!response.ok) throw new Error("Upvote failed");
      liked = true;
      try {
        localStorage.setItem(key, "1");
      } catch {}
      count.textContent = String(Number(count.textContent) + 1);
      showToast(button.dataset.success ?? "", "success", button);
      if (event.isTrusted && performance.now() - started < soundConfirmationWindow)
        playSound("confirm");
    } catch {
      dismissFeedback = showToast(button.dataset.error ?? "", "error", button);
    } finally {
      pending = false;
      sync();
    }
  });
}
