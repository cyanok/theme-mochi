import PhotoSwipe, { type PhotoSwipeOptions, type SlideData } from "photoswipe";

import "photoswipe/style.css";
import "../css/pages/photo-lightbox.css";

export { installImageThumbnails } from "./image-thumbnails";

export interface PreviewImage extends SlideData {
  src: string;
  alt: string;
  width: number;
  height: number;
}

// Successful original dimensions only, scoped to this document/module lifetime.
// Closing a viewer must not send already-read resources back through the HTML loading slide.
const loadedOriginals = new Map<string, { width: number; height: number }>();
const originalKey = (src: string) => new URL(src, location.href).href;

const zh = () => document.documentElement.lang.startsWith("zh");

/** Shared viewer; album discovery and loading feedback remain in photo-lightbox. */
export function createImageViewer(
  slides: PreviewImage[],
  trigger: HTMLElement,
  options: Partial<PhotoSwipeOptions> = {},
  signal?: AbortSignal,
) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const viewer: PhotoSwipe = new PhotoSwipe({
    dataSource: slides,
    index: 0,
    loop: false,
    bgOpacity: 1,
    mainClass: "mochi-photo-lightbox",
    showHideAnimationType: reduced ? "none" : "fade",
    zoomAnimationDuration: reduced ? 0 : 200,
    returnFocus: false,
    // MingCute icons, through PhotoSwipe's public UI options.
    closeSVG:
      '<svg class="pswp__icn" aria-hidden="true" viewBox="0 0 24 24" width="24" height="24"><path fill="currentColor" d="M10.586 12.001L4.929 6.344c-.359-.41-.404-1.01 0-1.414c.404-.405 1.005-.359 1.414 0L12 10.586l5.657-5.656c.409-.359 1.01-.404 1.414 0s.359 1.005 0 1.414l-5.657 5.657l5.657 5.656c.359.41.404 1.011 0 1.415s-1.005.359-1.414 0L12 13.415l-5.657 5.657c-.409.359-1.01.404-1.414 0s-.359-1.005 0-1.414Z"/></svg>',
    arrowPrevSVG:
      '<svg class="pswp__icn" aria-hidden="true" viewBox="0 0 24 24" width="24" height="24"><path fill="currentColor" d="m10.414 12l4.95 4.95c.422.481.381 1.233-.207 1.573c-.407.235-.868.139-1.207-.159l-5.657-5.657C8.114 12.503 8 12.278 8 12s.114-.503.293-.707l5.657-5.657c.204-.179.429-.293.707-.293c.927 0 1.281 1.053.707 1.707Z"/></svg>',
    arrowNextSVG:
      '<svg class="pswp__icn" aria-hidden="true" viewBox="0 0 24 24" width="24" height="24"><path fill="currentColor" d="m13.586 12l-4.95-4.95c-.574-.654-.22-1.707.707-1.707c.278 0 .503.114.707.293l5.657 5.657c.179.204.293.429.293.707s-.114.503-.293.707l-5.657 5.657c-.339.298-.8.394-1.207.159c-.588-.34-.629-1.092-.207-1.573Z"/></svg>',
    zoomSVG:
      '<svg class="pswp__icn" aria-hidden="true" viewBox="0 0 24 24" width="24" height="24"><path fill="currentColor" d="M11.5 11.5V14c-.013.198-.033.325-.134.5a1 1 0 0 1-.607.466c-.656.176-1.217-.327-1.259-.966v-2.5H7c-.755-.05-1.269-.802-.866-1.5c.088-.152.214-.278.366-.366c.175-.101.302-.121.5-.134h2.5V7c.013-.198.033-.325.134-.5c.132-.228.353-.398.607-.466c.656-.176 1.217.327 1.259.966v2.5H14c.755.05 1.269.802.866 1.5a1 1 0 0 1-.366.366c-.175.101-.302.121-.5.134Zm5.676 4.262l3.652 3.652c.359.41.405 1.01 0 1.414c-.404.405-1.004.359-1.414 0l-3.652-3.652c-1.145.85-2.399 1.459-3.814 1.702C5.871 19.921.72 14.327 2.272 8.355a8.5 8.5 0 0 1 1.979-3.618A8.55 8.55 0 0 1 7.68 2.478c6.112-2.146 12.292 3.095 11.198 9.47c-.243 1.415-.852 2.669-1.702 3.814M9.938 4.025a6.5 6.5 0 0 0-3.844 1.697a6.5 6.5 0 0 0-1.727 2.622c-1.558 4.436 2.021 9.03 6.695 8.631a6.5 6.5 0 0 0 3.844-1.697a6.5 6.5 0 0 0 1.727-2.622c1.558-4.436-2.021-9.03-6.695-8.631"/></svg>',
    closeTitle: zh() ? "关闭预览" : "Close preview",
    zoomTitle: zh() ? "放大／缩小" : "Zoom",
    arrowPrevTitle: zh() ? "上一张" : "Previous image",
    arrowNextTitle: zh() ? "下一张" : "Next image",
    errorMsg: zh() ? "图片未能加载" : "Image could not be loaded",
    paddingFn: (size) => ({
      top: (viewer.topBar?.offsetHeight || 60) + 16,
      bottom:
        (viewer.element?.querySelector<HTMLElement>(".pswp__photo-filmstrip")?.offsetHeight || 0) +
        20,
      left: size.x < 600 ? 16 : 72,
      right: size.x < 600 ? 16 : 72,
    }),
    ...options,
  });
  // PhotoSwipe 5.4.4 can strand opening when a concurrent zoom transition finishes later.
  // Keep zoom responsive without a second transition until the opening animation ends.
  let leavingPage = false;
  let closeRequested = false;
  const openingEvents = new AbortController();
  // PhotoSwipe ignores close() until opening ends and binds Escape only afterwards.
  viewer.on("openingAnimationStart", () => {
    const options = { capture: true, signal: openingEvents.signal };
    viewer.element?.addEventListener(
      "click",
      (event) => {
        if (event.target instanceof Element && event.target.closest(".pswp__button--close"))
          closeRequested = true;
      },
      options,
    );
    document.addEventListener(
      "keydown",
      (event) => {
        if (
          event.key === "Escape" &&
          !event.altKey &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.shiftKey
        ) {
          event.preventDefault();
          closeRequested = true;
        }
      },
      options,
    );
  });
  const closeOnLeave = () => {
    leavingPage = true;
    // A departing dialog must not take focus back from the restored page.
    viewer.options.trapFocus = false;
    viewer.options.showHideAnimationType = "none";
    viewer.close();
  };
  const zoomAnimationDuration = viewer.options.zoomAnimationDuration;
  viewer.options.zoomAnimationDuration = 0;
  viewer.on("openingAnimationEnd", () => {
    openingEvents.abort();
    viewer.options.zoomAnimationDuration = zoomAnimationDuration;
    if (leavingPage || closeRequested) queueMicrotask(() => viewer.close());
  });
  const pending = new Map<string, HTMLImageElement>();
  // No invented aspect ratio: unknown originals get a local loading slide until that
  // resource's actual dimensions arrive. Only current/adjacent slides request images.
  viewer.addFilter("itemData", (data) => {
    const known = data.src && loadedOriginals.get(originalKey(data.src));
    if (known) return { ...data, ...known, msrc: data.src };
    return data.width && data.height ? data : { ...data, type: "html", html: "" };
  });
  viewer.on("loadComplete", ({ content, isError }) => {
    if (!content.data.src) return;
    const key = originalKey(content.data.src);
    if (isError) {
      loadedOriginals.delete(key);
    } else if (content.element instanceof HTMLImageElement && content.element.naturalWidth) {
      loadedOriginals.set(key, {
        width: content.element.naturalWidth,
        height: content.element.naturalHeight,
      });
    }
  });
  viewer.on("contentLoad", (event) => {
    const { content } = event;
    if (content.data.type !== "html" || !content.data.src) return;
    event.preventDefault();
    const box = document.createElement("div");
    box.className = "preview-image-status";
    content.element = box;
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    const retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = zh() ? "重试" : "Retry";
    const original = originalLink(content.data.src);
    box.append(status, retry, original);
    const load = () => {
      status.textContent = zh() ? "正在载入图片…" : "Loading image…";
      retry.hidden = true;
      const src = content.data.src!;
      const image = new Image();
      pending.set(src, image);
      image.onload = () => {
        if (!viewer.isOpen || viewer.isDestroying || pending.get(src) !== image) return;
        pending.delete(src);
        if (!image.naturalWidth) return;
        loadedOriginals.set(originalKey(src), {
          width: image.naturalWidth,
          height: image.naturalHeight,
        });
        const restoreFocus = box.contains(document.activeElement);
        slides.forEach((slide, index) => {
          if (slide.src !== src) return;
          slide.width = image.naturalWidth;
          slide.height = image.naturalHeight;
          viewer.refreshSlideContent(index);
        });
        if (restoreFocus) viewer.element?.focus({ preventScroll: true });
      };
      image.onerror = () => {
        if (pending.get(src) !== image) return;
        pending.delete(src);
        status.textContent = zh() ? "图片未能加载" : "Image could not be loaded";
        retry.hidden = false;
      };
      image.src = src;
    };
    retry.addEventListener("click", load);
    load();
  });
  viewer.addFilter("contentErrorElement", (element, content) => {
    const retry = document.createElement("button");
    retry.textContent = zh() ? "重试" : "Retry";
    retry.type = "button";
    retry.addEventListener("click", () => {
      viewer.element?.focus({ preventScroll: true });
      viewer.refreshSlideContent(content.index);
    });
    element.append(retry, originalLink(content.data.src!));
    return element;
  });
  viewer.on("uiRegister", () => {
    viewer.ui?.registerElement({
      name: "photo-title",
      order: 8,
      onInit: (element) => {
        element.setAttribute("aria-live", "polite");
        viewer.on("change", () => {
          element.textContent = slides[viewer.currIndex]?.alt ?? "";
          element.title = element.textContent;
          viewer.element?.setAttribute(
            "aria-label",
            element.textContent || (zh() ? "图片预览" : "Image preview"),
          );
          viewer.element?.setAttribute("aria-modal", "true");
        });
      },
    });
  });
  installWheelNavigation(viewer);
  window.addEventListener("popstate", closeOnLeave);
  window.addEventListener("pagehide", closeOnLeave);
  signal?.addEventListener("abort", closeOnLeave, { once: true });
  viewer.on("beforeOpen", () => document.documentElement.classList.add("photo-lightbox-open"));
  viewer.on("destroy", () => {
    openingEvents.abort();
    pending.forEach((image) => {
      image.onload = image.onerror = null;
      image.removeAttribute("src");
    });
    pending.clear();
    document.documentElement.classList.remove("photo-lightbox-open");
    window.removeEventListener("popstate", closeOnLeave);
    window.removeEventListener("pagehide", closeOnLeave);
    signal?.removeEventListener("abort", closeOnLeave);
    if (!leavingPage && trigger.isConnected) trigger.focus({ preventScroll: true });
  });
  return viewer;
}

function originalLink(src: string) {
  const link = document.createElement("a");
  link.href = src;
  link.target = "_blank";
  link.rel = "noopener";
  link.textContent = zh() ? "查看原图" : "Open original image";
  return link;
}

/** One navigation per wheel gesture; a quiet interval releases trackpad inertia. */
export function installWheelNavigation(viewer: PhotoSwipe) {
  let last = -Infinity;
  let amount = 0;
  let switched = false;
  viewer.on("wheel", (event) => {
    const e = event.originalEvent;
    const slide = viewer.currSlide;
    if (e.ctrlKey || e.metaKey || !slide || !viewer.isOpen || viewer.isDestroying) return;
    if (!(e.target instanceof Element) || !e.target.closest(".pswp__scroll-wrap")) return;
    if (e.target.closest("button, a, .pswp__top-bar, .pswp__photo-filmstrip")) return;
    if (slide.currZoomLevel > slide.zoomLevels.initial + 0.01) return;
    event.preventDefault();
    const now = performance.now();
    if (now - last > 220) {
      amount = 0;
      switched = false;
    }
    last = now;
    if (switched || viewer.getNumItems() < 2 || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1);
    if (amount && Math.sign(amount) !== Math.sign(delta)) amount = 0;
    amount += delta;
    if (Math.abs(amount) < 48) return;
    switched = true;
    const index = viewer.currIndex + Math.sign(amount);
    if (index >= 0 && index < viewer.getNumItems()) viewer.goTo(index);
  });
}
