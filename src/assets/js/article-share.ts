import { articleShareUrl, socialShareUrl } from "./share-links";
import { soundConfirmation } from "./sound";

export function initArticleShare(
  actions: HTMLElement,
  dialog: HTMLDialogElement,
  signal?: AbortSignal,
) {
  const trigger = actions.querySelector<HTMLButtonElement>("[data-open-share]")!;
  let returnFocus: HTMLElement = trigger;
  const input = dialog.querySelector<HTMLInputElement>("[data-share-url]")!;
  const copy = dialog.querySelector<HTMLButtonElement>("[data-copy-share]")!;
  const copyLabel = dialog.querySelector<HTMLElement>("[data-copy-label]")!;
  const copyFallback = dialog.querySelector<HTMLElement>("[data-copy-fallback]")!;
  const copyText = copyLabel.textContent;
  const status = dialog.querySelector<HTMLElement>("[data-share-status]")!;
  const detail = dialog.querySelector<HTMLElement>("[data-share-detail]")!;
  const media = dialog.querySelector<HTMLImageElement>("[data-share-media]")!;
  const download = dialog.querySelector<HTMLAnchorElement>("[data-download-poster]")!;
  const channels = [...dialog.querySelectorAll<HTMLElement>("[data-share-channel]")];
  const url = articleShareUrl(dialog.dataset.url!, location.href);
  const title = dialog.dataset.title ?? "";
  input.value = url;
  let selected: HTMLElement | undefined;
  let generation = 0;
  let copying = false;
  let copyGeneration = 0;
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  function resetCopy() {
    copyGeneration++;
    clearTimeout(copyTimer);
    copyLabel.textContent = copyText;
  }
  const images = new Map<string, string>();
  const instructions = [...dialog.querySelectorAll<HTMLElement>("[data-share-instructions]")];
  for (const channel of channels) {
    const href = socialShareUrl(channel.dataset.shareChannel!, url, title);
    if (href && channel instanceof HTMLAnchorElement) channel.href = href;
  }
  function resetDetail() {
    generation++;
    detail.hidden = true;
    media.hidden = true;
    media.removeAttribute("src");
    download.hidden = true;
    download.removeAttribute("href");
    channels.forEach((channel) => {
      if (channel.hasAttribute("aria-pressed")) channel.setAttribute("aria-pressed", "false");
    });
    instructions.forEach((instruction) => {
      instruction.hidden = true;
    });
    status.textContent = "";
  }
  trigger.addEventListener("click", (event) => {
    // A quick action delegates to this same trigger after restoring its own origin.
    returnFocus =
      !event.isTrusted &&
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
        ? document.activeElement
        : trigger;
    resetDetail();
    resetCopy();
    copyFallback.hidden = true;
    dialog.showModal();
    dialog.focus({ preventScroll: true });
    document.documentElement.classList.add("article-share-open");
  });
  dialog.querySelector("[data-close-share]")!.addEventListener("click", () => dialog.close());
  dialog.addEventListener("keydown", (event) => {
    if (event.key !== "Tab") return;
    const controls = [
      ...dialog.querySelectorAll<HTMLElement>("button:not(:disabled), a[href], input"),
    ].filter((element) => element.getClientRects().length > 0);
    const first = controls[0];
    const last = controls.at(-1);
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  });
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
    resetDetail();
    resetCopy();
    document.documentElement.classList.remove("article-share-open");
    returnFocus.focus({ preventScroll: true });
  });
  const close = () => {
    if (dialog.open) dialog.close();
  };
  window.addEventListener("pagehide", close, { signal });
  signal?.addEventListener(
    "abort",
    () => {
      close();
      resetCopy();
    },
    { once: true },
  );
  dialog.querySelector("[data-close-share-detail]")!.addEventListener("click", () => {
    resetDetail();
    selected?.focus();
  });
  copy.addEventListener("click", async (event) => {
    if (copying) return;
    copying = true;
    resetCopy();
    const request = copyGeneration;
    const confirm = soundConfirmation(event);
    copy.setAttribute("aria-disabled", "true");
    try {
      await navigator.clipboard.writeText(url);
      if (!dialog.open || request !== copyGeneration) return;
      copyFallback.hidden = true;
      copyLabel.textContent = dialog.dataset.copied ?? "";
      copyTimer = setTimeout(resetCopy, 2000);
      confirm();
    } catch {
      if (!dialog.open || request !== copyGeneration) return;
      copyFallback.hidden = false;
      input.focus();
      input.select();
    } finally {
      copying = false;
      copy.removeAttribute("aria-disabled");
    }
  });
  for (const button of channels.filter((channel) => channel instanceof HTMLButtonElement)) {
    button.addEventListener("click", async () => {
      const channel = button.dataset.shareChannel!;
      const wasSelected = selected === button && !detail.hidden;
      resetDetail();
      selected = button;
      if (wasSelected) return;
      const request = generation;
      button.setAttribute("aria-pressed", "true");
      detail.hidden = false;
      dialog.querySelector<HTMLElement>("#share-detail-title")!.textContent =
        button.textContent!.trim();
      instructions.find(
        (instruction) => instruction.dataset.shareInstructions === channel,
      )!.hidden = false;
      status.textContent = dialog.dataset.generating ?? "";
      try {
        const key = channel === "poster" ? "poster" : "qr";
        let src = images.get(key);
        if (!src) {
          const renderer = await import("./share-media");
          src =
            key === "qr"
              ? await renderer.createQr(url)
              : await renderer.createPoster({
                  url,
                  title,
                  excerpt: dialog.dataset.excerpt ?? "",
                  site: dialog.dataset.site ?? "",
                  author: dialog.dataset.author ?? "",
                  date: dialog.dataset.date ?? "",
                  scanLabel: dialog.dataset.scanLabel ?? "",
                  accent: getComputedStyle(document.documentElement)
                    .getPropertyValue("--color-accent")
                    .trim(),
                });
          images.set(key, src);
        }
        // A late render must not reopen a closed preview or replace another channel.
        if (request !== generation || !dialog.open) return;
        media.alt = key === "qr" ? dialog.dataset.scanLabel! : dialog.dataset.posterAlt!;
        media.classList.toggle("is-poster", key === "poster");
        media.src = src;
        media.hidden = false;
        if (key === "poster") {
          download.href = src;
          download.download = "mochi-article.png";
          download.hidden = false;
        }
        status.textContent = "";
      } catch {
        if (request === generation && dialog.open)
          status.textContent = dialog.dataset.mediaError ?? "";
      }
    });
  }
}
