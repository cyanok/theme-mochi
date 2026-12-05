import { hasLightGallery } from "./reading-response";

/** Enhance images only in the supplied theme-owned regions. */
export function initContentImages(groupRoot: HTMLElement | HTMLElement[], signal?: AbortSignal) {
  const roots = Array.isArray(groupRoot) ? groupRoot : [groupRoot];
  let opening = false;
  const enhanced = new Map<HTMLElement, Map<string, string | null>>();
  // Responsive images report density-corrected natural sizes, not resource pixels.
  const responsive = (image: HTMLImageElement) =>
    Boolean(image.srcset || image.closest("picture")?.querySelector("source[srcset]"));
  function images() {
    return roots
      .flatMap((root) => [...root.querySelectorAll<HTMLImageElement>("img")])
      .filter((image) => {
        try {
          if (!/^https?:$/.test(new URL(image.currentSrc || image.src, location.href).protocol))
            return false;
        } catch {
          return false;
        }
        if (
          image.closest(
            "button, [contenteditable], [data-no-preview], .message-emote, .emoji, .emote, [role=presentation], [aria-hidden=true]",
          )
        )
          return false;
        if (/emote|emoji|lottie/i.test(`${image.className} ${image.title}`)) return false;
        if (/\.svg(?:[?#]|$)/i.test(image.src)) return false;
        const width = image.naturalWidth || Number(image.getAttribute("width"));
        const height = image.naturalHeight || Number(image.getAttribute("height"));
        if (!responsive(image) && width > 0 && height > 0 && width <= 72 && height <= 72)
          return false;
        for (
          let parent = image.parentElement;
          parent && !roots.includes(parent);
          parent = parent.parentElement
        )
          if (parent.localName.includes("-")) return false;
        const link = image.closest<HTMLAnchorElement>("a[href]");
        return (
          !link ||
          (!link.hasAttribute("download") && [image.src, image.currentSrc].includes(link.href))
        );
      });
  }
  function prepare() {
    const current = new Set<HTMLElement>();
    for (const image of images()) {
      const control = image.closest<HTMLAnchorElement>("a[href]") ?? image;
      current.add(control);
      if (!enhanced.has(control))
        enhanced.set(
          control,
          new Map(
            ["aria-haspopup", "tabindex", "role", "aria-label", "data-image-preview"].map(
              (name) => [name, control.getAttribute(name)],
            ),
          ),
        );
      control.setAttribute("aria-haspopup", "dialog");
      control.setAttribute("data-image-preview", "");
      if (control === image) {
        image.tabIndex = 0;
        image.setAttribute("role", "button");
        image.setAttribute(
          "aria-label",
          `${document.documentElement.lang.startsWith("zh") ? "查看图片" : "View image"}${image.alt ? `：${image.alt}` : ""}`,
        );
      }
    }
    // A tiny image may only be identifiable after loading; remove our inactive tab stop.
    for (const [control, attributes] of enhanced) {
      if (current.has(control)) continue;
      for (const [name, value] of attributes)
        if (value === null) control.removeAttribute(name);
        else control.setAttribute(name, value);
      enhanced.delete(control);
    }
  }
  async function open(image: HTMLImageElement) {
    if (opening || document.querySelector(".pswp, dialog[open]")) return;
    const group = images();
    if (!group.includes(image)) return;
    opening = true;
    const trigger = image.closest<HTMLAnchorElement>("a[href]") ?? image;
    trigger.setAttribute("aria-busy", "true");
    try {
      const { createImageViewer, installImageThumbnails } = await import("./image-viewer");
      if (signal?.aborted || !trigger.isConnected || document.querySelector(".pswp, dialog[open]"))
        return;
      const slides = group.map((item) => {
        const src = item.closest<HTMLAnchorElement>("a[href]")?.href || item.currentSrc || item.src;
        const measured = !responsive(item) && src === (item.currentSrc || item.src);
        return {
          src,
          thumbnail: item.currentSrc || item.src,
          msrc: measured && item.complete && item.naturalWidth ? src : undefined,
          width: measured ? item.naturalWidth : 0,
          height: measured ? item.naturalHeight : 0,
          alt: item.alt,
        };
      });
      const viewer = createImageViewer(slides, trigger, { index: group.indexOf(image) }, signal);
      if (slides.length > 1) installImageThumbnails(viewer, slides);
      viewer.init();
    } catch {
      if (!signal?.aborted && trigger.isConnected)
        location.assign(
          image.closest<HTMLAnchorElement>("a[href]")?.href || image.currentSrc || image.src,
        );
    } finally {
      opening = false;
      trigger.removeAttribute("aria-busy");
    }
  }
  for (const root of roots) {
    root.addEventListener("click", (event) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const image =
        target instanceof HTMLImageElement ? target : target.closest("a")?.querySelector("img");
      if (!image || !images().includes(image)) return;
      event.preventDefault();
      void open(image);
    });
    root.addEventListener("keydown", (event) => {
      if (
        !(event.target instanceof HTMLImageElement) ||
        !["Enter", " "].includes(event.key) ||
        !images().includes(event.target)
      )
        return;
      event.preventDefault();
      void open(event.target);
    });
    root.addEventListener("load", prepare, true);
    root.addEventListener("page-appended", prepare);
  }
  prepare();
}

/** Only explicitly theme-owned regions join the article group. */
export function initArticleImages(signal: AbortSignal) {
  const roots = [
    ...document.querySelectorAll<HTMLElement>('.post-cover-link[data-content-preview="true"]'),
  ];
  const prose = document.querySelector<HTMLElement>(
    '#article-content[data-content-preview="true"]',
  );
  if (prose && !hasLightGallery(document)) roots.push(prose);
  if (roots.length) initContentImages(roots, signal);
}
