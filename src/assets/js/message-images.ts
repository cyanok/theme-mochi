/** Delegation also covers images in newly appended notes; the native dialog owns focus trapping. */
export function initMessageImages(root: HTMLElement, signal: AbortSignal) {
  const dialog = root.querySelector<HTMLDialogElement>("[data-message-image-dialog]")!;
  const preview = dialog.querySelector<HTMLImageElement>("[data-message-image-preview]")!;
  const original = dialog.querySelector<HTMLAnchorElement>("[data-message-image-original]")!;
  const error = dialog.querySelector<HTMLElement>("[data-message-image-error]")!;
  let trigger: HTMLImageElement | undefined;
  function open(image: HTMLImageElement) {
    if (dialog.open) return;
    trigger = image;
    error.hidden = true;
    preview.hidden = false;
    preview.alt = image.alt;
    preview.src = image.currentSrc || image.src;
    original.href = image.src;
    dialog.showModal();
    document.documentElement.classList.add("message-image-open");
  }
  root.addEventListener(
    "click",
    (event) => {
      if (
        event.target instanceof HTMLImageElement &&
        event.target.hasAttribute("data-message-preview")
      )
        open(event.target);
    },
    { signal },
  );
  root.addEventListener(
    "keydown",
    (event) => {
      if (
        (event.key === "Enter" || event.key === " ") &&
        event.target instanceof HTMLImageElement &&
        event.target.hasAttribute("data-message-preview")
      ) {
        event.preventDefault();
        open(event.target);
      }
    },
    { signal },
  );
  preview.addEventListener(
    "error",
    () => {
      preview.hidden = true;
      error.hidden = false;
    },
    { signal },
  );
  dialog
    .querySelector("[data-message-image-close]")!
    .addEventListener("click", () => dialog.close(), { signal });
  dialog.addEventListener(
    "click",
    (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      )
        dialog.close();
    },
    { signal },
  );
  function reset() {
    document.documentElement.classList.remove("message-image-open");
    preview.removeAttribute("src");
    original.removeAttribute("href");
  }
  dialog.addEventListener(
    "close",
    () => {
      reset();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
      trigger = undefined;
    },
    { signal },
  );
  function leave() {
    trigger = undefined;
    if (dialog.open) dialog.close();
    reset();
  }
  window.addEventListener("pagehide", leave, { signal });
  signal.addEventListener("abort", leave, { once: true });
}
