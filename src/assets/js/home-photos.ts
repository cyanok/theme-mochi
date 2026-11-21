interface HomePhoto {
  spec: { url: string; cover?: string; displayName?: string; description?: string };
}

function imageUrl(value: string | undefined) {
  if (!value) return "";
  try {
    const url = new URL(value, location.href);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

/** A bounded public query: homepage selection must never discover the whole album. */
export async function loadHomePhotos(tag: string, signal: AbortSignal) {
  const url = new URL("/apis/api.photo.halo.run/v1alpha1/photos", location.href);
  url.search = new URLSearchParams({ tag, page: "1", size: "5" }).toString();
  const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("Home photos unavailable");
  const result: { items: HomePhoto[] } = await response.json();
  signal.throwIfAborted();
  return result.items.slice(0, 5).flatMap(({ spec }) => {
    const src = imageUrl(spec.url);
    return src
      ? [
          {
            src,
            thumbnail: imageUrl(spec.cover) || src,
            title: spec.displayName || "",
            description: spec.description || "",
          },
        ]
      : [];
  });
}

export function initHomePhotos(root: HTMLElement) {
  const list = root.querySelector<HTMLElement>("[data-home-photo-list]")!;
  const template = root.querySelector<HTMLTemplateElement>("[data-home-photo-template]")!;
  const page = document.documentElement;
  const releaseSpace = () => {
    delete page.dataset.homePhotosRestoring;
    page.style.removeProperty("--restored-home-photos-height");
    window.removeEventListener("resize", releaseSpace);
  };
  if (page.dataset.homePhotosRestoring) window.addEventListener("resize", releaseSpace);
  let request: AbortController | undefined;
  let loaded = false;
  let opening = false;
  let active = true;

  async function load() {
    if (loaded || request) return;
    const current = new AbortController();
    request = current;
    try {
      const photos = await loadHomePhotos(root.dataset.photoTag!, current.signal);
      if (!active || request !== current) return;
      list.replaceChildren(
        ...photos.map((photo, index) => {
          const card = template.content.firstElementChild!.cloneNode(true) as HTMLAnchorElement;
          card.href = photo.src;
          const image = card.querySelector("img")!;
          image.src = photo.thumbnail;
          const title = photo.title || `${root.dataset.untitled} ${index + 1}`;
          card.querySelector(".home-photo-name")!.textContent = title;
          const description = card.querySelector<HTMLElement>(".home-photo-description")!;
          description.textContent = index === 0 ? photo.description : "";
          description.hidden = !description.textContent;
          image.addEventListener("error", () => card.classList.add("has-image-error"));
          return card;
        }),
      );
      list.dataset.count = String(photos.length);
      root.hidden = !photos.length;
      loaded = true;
    } catch {
      // An unavailable optional preview leaves the rest of the homepage untouched.
      if (request === current) root.hidden = true;
    } finally {
      if (request === current) {
        request = undefined;
        releaseSpace();
      }
    }
  }

  list.addEventListener("click", async (event) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
      return;
    const trigger = (event.target as Element).closest<HTMLAnchorElement>(".home-photo");
    if (!trigger) return;
    event.preventDefault();
    if (opening || document.querySelector(".pswp, dialog[open]")) return;
    opening = true;
    trigger.setAttribute("aria-busy", "true");
    try {
      const { createImageViewer, installImageThumbnails } = await import("./image-viewer");
      if (!active || !trigger.isConnected || document.querySelector(".pswp, dialog[open]")) return;
      const cards = [...list.querySelectorAll<HTMLAnchorElement>(".home-photo")];
      const slides = cards.map((card) => {
        const image = card.querySelector("img")!;
        const thumbnail = image.currentSrc || image.src;
        const sameResource = card.href === thumbnail;
        return {
          src: card.href,
          thumbnail,
          msrc: sameResource && image.complete && image.naturalWidth ? card.href : undefined,
          alt: card.querySelector(".home-photo-name")!.textContent!,
          width: sameResource ? image.naturalWidth : 0,
          height: sameResource ? image.naturalHeight : 0,
        };
      });
      const viewer = createImageViewer(slides, trigger, { index: cards.indexOf(trigger) });
      if (slides.length > 1) installImageThumbnails(viewer, slides);
      viewer.init();
    } catch {
      if (active && trigger.isConnected) location.assign(trigger.href);
    } finally {
      opening = false;
      trigger.removeAttribute("aria-busy");
    }
  });

  window.addEventListener("pagehide", () => {
    active = false;
    request?.abort();
    request = undefined;
  });
  window.addEventListener("pageshow", () => {
    active = true;
    void load();
  });
  void load();
}
