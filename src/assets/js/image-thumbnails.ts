import type PhotoSwipe from "photoswipe";

interface ThumbnailImage {
  src: string;
  thumbnail: string;
  alt: string;
}

/** Shared navigation only. Album fetching and feedback stay with the gallery. */
export function installImageThumbnails(
  viewer: PhotoSwipe,
  slides: ThumbnailImage[],
  feedback?: HTMLElement,
  labels = {
    thumbnails: document.documentElement.lang.startsWith("zh") ? "选择预览图片" : "Choose image",
    previous: document.documentElement.lang.startsWith("zh")
      ? "向前滚动缩略图"
      : "Scroll thumbnails backward",
    next: document.documentElement.lang.startsWith("zh")
      ? "向后滚动缩略图"
      : "Scroll thumbnails forward",
  },
) {
  const zh = document.documentElement.lang.startsWith("zh");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let thumbnails: HTMLElement;
  let rail: HTMLElement;
  let scrollPrevious: HTMLButtonElement;
  let scrollNext: HTMLButtonElement;
  let buttons: HTMLButtonElement[] = [];
  let selectedSlide: ThumbnailImage | undefined;
  const updateScrollControls = () => {
    const overflowing = thumbnails.scrollWidth > rail.clientWidth + 1;
    scrollPrevious.hidden = !overflowing;
    scrollNext.hidden = !overflowing;
    scrollPrevious.disabled = thumbnails.scrollLeft <= 1;
    scrollNext.disabled =
      thumbnails.scrollLeft + thumbnails.clientWidth >= thumbnails.scrollWidth - 1;
    if (
      [scrollPrevious, scrollNext].some(
        (button) => (button.disabled || button.hidden) && document.activeElement === button,
      )
    )
      viewer.element?.focus({ preventScroll: true });
  };

  const selectThumbnail = (recenter = false) => {
    buttons.forEach((button, index) => {
      const selected = index === viewer.currIndex;
      button.setAttribute("aria-current", String(selected));
      button.tabIndex = selected ? 0 : -1;
    });
    const selected = buttons[viewer.currIndex];
    const currentSlide = slides[viewer.currIndex];
    if (selected && (recenter || currentSlide !== selectedSlide)) {
      // Scroll this strip only; never move the gallery behind the dialog.
      thumbnails.scrollTo({
        left: selected.offsetLeft - (thumbnails.clientWidth - selected.offsetWidth) / 2,
        behavior: "instant",
      });
    }
    selectedSlide = currentSlide;
    updateScrollControls();
  };
  const renderThumbnails = () => {
    const focused = thumbnails.contains(document.activeElement);
    buttons = slides.map((slide, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "photo-thumbnail";
      const title = slide.alt || `${zh ? "图片" : "Image"} ${index + 1}`;
      button.setAttribute("aria-label", title);
      button.title = title;
      const image = document.createElement("img");
      image.src = slide.thumbnail;
      image.alt = "";
      image.loading = "lazy";
      image.draggable = false;
      const label = document.createElement("span");
      label.textContent = title;
      button.append(image, label);
      button.addEventListener("click", () => viewer.goTo(index));
      return button;
    });
    thumbnails.replaceChildren(...buttons);
    thumbnails.hidden = slides.length < 2;
    selectThumbnail(true);
    if (focused) buttons[viewer.currIndex]?.focus({ preventScroll: true });
  };

  viewer.on("change", () => selectThumbnail());
  viewer.on("uiRegister", () => {
    viewer.ui?.registerElement({
      name: "photo-filmstrip",
      appendTo: "root",
      onInit: (element) => {
        thumbnails = document.createElement("nav");
        thumbnails.className = "photo-thumbnail-list";
        thumbnails.setAttribute("aria-label", labels.thumbnails);
        rail = document.createElement("div");
        rail.className = "photo-thumbnail-rail";
        const scrollButton = (direction: number, label: string) => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "photo-thumbnail-scroll";
          button.setAttribute("aria-label", label);
          button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${direction < 0 ? "m15 5-7 7 7 7" : "m9 5 7 7-7 7"}" /></svg>`;
          button.addEventListener("click", () => {
            thumbnails.scrollBy({
              left: direction * thumbnails.clientWidth * 0.75,
              behavior: reduced ? "instant" : "smooth",
            });
          });
          return button;
        };
        scrollPrevious = scrollButton(-1, labels.previous);
        scrollNext = scrollButton(1, labels.next);
        rail.append(scrollPrevious, thumbnails, scrollNext);
        thumbnails.addEventListener("scroll", updateScrollControls, { passive: true });
        rail.addEventListener(
          "wheel",
          (event) => {
            if (event.ctrlKey || event.metaKey || thumbnails.scrollWidth <= thumbnails.clientWidth)
              return;
            event.preventDefault();
            event.stopPropagation();
            const delta =
              Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
            const scale =
              event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? thumbnails.clientWidth : 1;
            thumbnails.scrollBy({ left: delta * scale, behavior: "instant" });
          },
          { passive: false },
        );
        thumbnails.addEventListener("keydown", (event) => {
          let index = viewer.currIndex;
          if (event.key === "ArrowLeft") index--;
          else if (event.key === "ArrowRight") index++;
          else if (event.key === "Home") index = 0;
          else if (event.key === "End") index = slides.length - 1;
          else return;
          event.preventDefault();
          event.stopPropagation();
          index = Math.max(0, Math.min(index, slides.length - 1));
          viewer.goTo(index);
          buttons[index]?.focus({ preventScroll: true });
        });

        if (feedback) element.append(feedback);
        else element.classList.add("pswp__photo-filmstrip--content");
        element.append(rail);
        renderThumbnails();
      },
    });
  });
  viewer.on("resize", () => selectThumbnail(true));
  return renderThumbnails;
}
