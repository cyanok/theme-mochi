/** Delegation also covers images in newly appended notes; the native dialog owns focus trapping. */
export function initMessageImages(root: HTMLElement) {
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
  root.addEventListener("click", (event) => {
    if (
      event.target instanceof HTMLImageElement &&
      event.target.hasAttribute("data-message-preview")
    )
      open(event.target);
  });
  root.addEventListener("keydown", (event) => {
    if (
      (event.key === "Enter" || event.key === " ") &&
      event.target instanceof HTMLImageElement &&
      event.target.hasAttribute("data-message-preview")
    ) {
      event.preventDefault();
      open(event.target);
    }
  });
  preview.addEventListener("error", () => {
    preview.hidden = true;
    error.hidden = false;
  });
  dialog
    .querySelector("[data-message-image-close]")!
    .addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    )
      dialog.close();
  });
  dialog.addEventListener("close", () => {
    document.documentElement.classList.remove("message-image-open");
    preview.removeAttribute("src");
    original.removeAttribute("href");
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    trigger = undefined;
  });
  window.addEventListener("pagehide", () => {
    if (dialog.open) dialog.close();
  });
}
