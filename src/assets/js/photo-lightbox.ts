import { createImageViewer, installImageThumbnails } from "./image-viewer";
import { loadPhotoScope, type PhotoSlide } from "./photo-data";

export function openPhotoLightbox(
  root: HTMLElement,
  trigger: HTMLAnchorElement,
  signal?: AbortSignal,
) {
  const cards = [...root.querySelectorAll<HTMLAnchorElement>(".photo-card")];
  const slides: PhotoSlide[] = cards.map((card) => {
    const image = card.querySelector("img")!;
    const sameResource =
      new URL(card.dataset.photoSrc!, location.href).href === (image.currentSrc || image.src);
    return {
      photoId: card.dataset.photoId!,
      src: card.dataset.photoSrc!,
      thumbnail: image.currentSrc || image.src,
      msrc:
        sameResource && image.complete && image.naturalWidth ? card.dataset.photoSrc : undefined,
      width: sameResource ? image.naturalWidth : 0,
      height: sameResource ? image.naturalHeight : 0,
      alt: card.dataset.photoTitle ?? "",
    };
  });
  const group = new URL(location.href).searchParams.get("group") ?? "";
  const request = new AbortController();
  const viewer = createImageViewer(
    slides,
    trigger,
    {
      index: cards.indexOf(trigger),
      counter: false,
      closeTitle: root.dataset.close,
      zoomTitle: root.dataset.zoom,
      arrowPrevTitle: root.dataset.previous,
      arrowNextTitle: root.dataset.next,
      errorMsg: root.dataset.imageError,
    },
    signal,
  );
  let counter: HTMLElement;
  let loading = false;
  let complete = false;
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const retry = document.createElement("button");
  retry.type = "button";
  retry.textContent = root.dataset.retry!;
  retry.hidden = true;
  retry.addEventListener("click", () => void loadAlbum());
  const feedback = document.createElement("div");
  feedback.className = "photo-album-status";
  feedback.append(status, retry);
  const renderThumbnails = installImageThumbnails(viewer, slides, feedback, {
    thumbnails: root.dataset.thumbnails!,
    previous: root.dataset.scrollPrevious!,
    next: root.dataset.scrollNext!,
  });

  const updateStatus = () => {
    counter.textContent = complete ? `${viewer.currIndex + 1} / ${slides.length}` : "…";
    status.textContent = loading
      ? root.dataset.albumLoading!
      : complete
        ? ""
        : root.dataset.albumError!;
    retry.hidden = loading || complete;
    if (retry.hidden && document.activeElement === retry)
      viewer.element?.focus({ preventScroll: true });
    status.hidden = complete;
    feedback.parentElement?.setAttribute("aria-busy", String(loading));
  };
  async function loadAlbum() {
    if (loading || request.signal.aborted) return;
    loading = true;
    updateStatus();
    try {
      const all = await loadPhotoScope(root.dataset.photoApi!, group, request.signal);
      if (request.signal.aborted) return;
      const currentId = slides[viewer.currIndex].photoId;
      const index = all.findIndex((photo) => photo.photoId === currentId);
      // The selected photo may have been removed while the dialog was open.
      if (index < 0) throw new Error("Selected photo unavailable");
      const previous = new Map(slides.map((photo) => [photo.photoId, photo]));
      const previousOrder = slides.map((photo) => photo.photoId);
      all.forEach((photo) => {
        const known = previous.get(photo.photoId);
        if (known?.src === photo.src) {
          photo.width = known.width;
          photo.height = known.height;
        }
      });
      slides.splice(0, slides.length, ...all);
      // Cached slides are indexed; invalidate old positions when earlier pages are inserted.
      if (viewer.currIndex !== index) viewer.goTo(index);
      const positions = new Set([...previousOrder.keys(), index - 1, index, index + 1]);
      for (const i of positions) {
        if (
          slides[i] &&
          (slides[i].photoId !== previousOrder[i] ||
            slides[i].src !== previous.get(previousOrder[i])?.src)
        )
          viewer.refreshSlideContent(i);
      }
      viewer.dispatch("change");
      renderThumbnails();
      complete = true;
    } catch {
      // Keep visible photos usable when the public list cannot be loaded.
    } finally {
      if (!request.signal.aborted) {
        loading = false;
        updateStatus();
      }
    }
  }

  viewer.on("change", () => {
    if (counter && complete) counter.textContent = `${viewer.currIndex + 1} / ${slides.length}`;
  });
  viewer.on("uiRegister", () => {
    viewer.ui?.registerElement({
      name: "album-counter",
      order: 5,
      onInit: (element) => {
        counter = element;
        counter.classList.add("pswp__counter");
        counter.textContent = "…";
      },
    });
  });
  viewer.on("close", () => request.abort());
  const abort = () => request.abort();
  signal?.addEventListener("abort", abort, { once: true });
  viewer.on("destroy", () => signal?.removeEventListener("abort", abort));
  // Wait until opening has finished before replacing indexed slides.
  viewer.on("openingAnimationEnd", () => void loadAlbum());
  viewer.init();
}
