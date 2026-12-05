import { onPageMount } from "./page-lifecycle";
import { initMasonry, initPagedList } from "./paged-list";
import { initPhotoNavigation } from "./photo-navigation";

// Reuse only dimensions measured from the same displayed URL, never an original's EXIF
// for a potentially cropped cover. The current history entry also retains these sizes
// for reload/back; a later successful load corrects a changed resource at the same URL.
const imageSizes = new Map<string, { width: number; height: number }>();
try {
  for (const [url, size] of history.state?.mochiPhotoSizes ?? []) {
    if (typeof url === "string" && size?.width > 0 && size?.height > 0) imageSizes.set(url, size);
  }
} catch {}
function watchImages(root: ParentNode = document, signal?: AbortSignal) {
  const pageUrl = location.pathname + location.search;
  root.querySelectorAll<HTMLImageElement>("[data-photo-image]").forEach((image) => {
    image.closest(".photo-card")?.setAttribute("aria-haspopup", "dialog");
    if (image.dataset.observed) return;
    image.dataset.observed = "true";
    const remember = () => {
      if (
        !image.isConnected ||
        location.pathname + location.search !== pageUrl ||
        !image.naturalWidth ||
        !image.naturalHeight
      )
        return;
      image.width = image.naturalWidth;
      image.height = image.naturalHeight;
      imageSizes.set(image.src, { width: image.naturalWidth, height: image.naturalHeight });
      const state = history.state;
      if (state !== null && (typeof state !== "object" || Array.isArray(state))) return;
      try {
        // Save while the document is active; history writes during pagehide can be rejected.
        history.replaceState({ ...state, mochiPhotoSizes: [...imageSizes].slice(-100) }, "");
      } catch {
        // History restrictions must not prevent native navigation or image display.
      }
    };
    const size = imageSizes.get(image.src);
    if (size) {
      image.width = size.width;
      image.height = size.height;
    }
    image.addEventListener("load", remember, { once: true, signal });
    const failed = () => {
      image.hidden = true;
      const message = image.nextElementSibling as HTMLElement | null;
      if (message?.classList.contains("photo-image-error")) message.hidden = false;
    };
    image.addEventListener("error", failed, { once: true, signal });
    if (image.complete) {
      if (image.naturalWidth) remember();
      else failed();
    }
  });
}
onPageMount((signal) => {
  const gallery = document.querySelector<HTMLElement>("[data-photo-gallery]");
  if (!gallery) return;
  const watch = () => watchImages(gallery, signal);
  initPhotoNavigation(
    gallery,
    () => {
      watch();
      const list = gallery.querySelector("[data-page-items]")!;
      list.addEventListener("page-appended", watch);
      const masonry = initMasonry(gallery);
      const paging = initPagedList(gallery);
      return () => {
        masonry?.();
        paging?.();
        list.removeEventListener("page-appended", watch);
      };
    },
    signal,
  );
  let opening = false;
  gallery.addEventListener(
    "click",
    async (event) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const card = (event.target as Element).closest<HTMLAnchorElement>(".photo-card");
      if (!card) return;
      event.preventDefault();
      if (opening) return;
      opening = true;
      card.setAttribute("aria-busy", "true");
      try {
        const { openPhotoLightbox } = await import("./photo-lightbox");
        if (!signal.aborted && card.isConnected) openPhotoLightbox(gallery, card, signal);
      } catch {
        if (!signal.aborted && card.isConnected) location.assign(card.href);
      } finally {
        opening = false;
        card.removeAttribute("aria-busy");
      }
    },
    { signal },
  );
});
