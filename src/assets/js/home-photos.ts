interface HomePhoto {
  spec: { url: string; cover?: string; displayName?: string; description?: string };
}

type PreviewPhoto = Awaited<ReturnType<typeof loadHomePhotos>>[number];

function imageUrl(value: string | undefined) {
  if (!value) return "";
  try {
    const url = new URL(value, location.href);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function rememberPreview(tag: string, photos: PreviewPhoto[]) {
  const preview = { tag, photos };
  try {
    sessionStorage.setItem(
      "mochi.home-photos-layout",
      JSON.stringify({ tag, count: photos.length }),
    );
  } catch {
    // Without storage the next document will use the default loading layout.
  }
  const navigation = window.navigation;
  const key = navigation?.currentEntry?.key;
  if (key) {
    try {
      const previous = JSON.parse(sessionStorage.getItem("mochi.home-photos") ?? "{}");
      const current = Object.fromEntries(
        navigation
          .entries()
          .filter((entry) => previous[entry.key])
          .map((entry) => [entry.key, previous[entry.key]]),
      );
      current[key] = preview;
      sessionStorage.setItem("mochi.home-photos", JSON.stringify(current));
      return;
    } catch {
      // The History API can still be available when session storage is restricted.
    }
  }
  const state = history.state;
  if (state !== null && (typeof state !== "object" || Array.isArray(state))) return;
  try {
    history.replaceState({ ...state, mochiHomePhotos: preview }, "");
  } catch {
    // The gallery still works when the browser restricts history writes.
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

function renderHomePhotos(root: HTMLElement, photos: PreviewPhoto[]) {
  const list = root.querySelector<HTMLElement>("[data-home-photo-list]")!;
  const template = root.querySelector<HTMLTemplateElement>("[data-home-photo-template]")!;
  list.replaceChildren(
    ...photos.map((photo, index) => {
      const card = template.content.firstElementChild!.cloneNode(true) as HTMLAnchorElement;
      card.href = photo.src;
      const image = card.querySelector("img")!;
      const url = new URL(photo.thumbnail);
      if (
        url.origin === location.origin &&
        url.pathname.startsWith("/upload/") &&
        !url.search &&
        !url.hash
      ) {
        image.srcset = [400, 800, 1200, 1600]
          .map((width) => `${url.href}?width=${width} ${width}w`)
          .join(", ");
      }
      image.addEventListener("error", () => card.classList.add("has-image-error"));
      image.src = photo.thumbnail;
      card.querySelector(".home-photo-name")!.textContent =
        photo.title || `${root.dataset.untitled} ${index + 1}`;
      const description = card.querySelector<HTMLElement>(".home-photo-description")!;
      description.textContent = index === 0 ? photo.description : "";
      description.hidden = !description.textContent;
      return card;
    }),
  );
  list.dataset.count = String(photos.length);
  delete root.dataset.photoPending;
  root.hidden = !photos.length;
}

// Inline template scripts do not run when Swup replaces the main content.
export function restoreHomePhotos(root: HTMLElement, historyVisit: boolean) {
  const list = root.querySelector<HTMLElement>("[data-home-photo-list]")!;
  try {
    const { tag, count } = JSON.parse(sessionStorage.getItem("mochi.home-photos-layout") ?? "{}");
    if (tag === root.dataset.photoTag && Number.isInteger(count) && count >= 0 && count <= 5) {
      for (const tile of Array.from(list.children).slice(count)) tile.remove();
      list.dataset.count = String(count);
      if (count === 0) delete root.dataset.photoPending;
    }
  } catch {
    // A first visit can still reserve the default five-tile layout.
  }
  if (!historyVisit) return;
  let saved = history.state?.mochiHomePhotos;
  const key = window.navigation?.currentEntry?.key;
  if (key) {
    try {
      saved = JSON.parse(sessionStorage.getItem("mochi.home-photos") ?? "{}")[key] ?? saved;
    } catch {
      // The History API is the fallback for a restricted session store.
    }
  }
  if (
    saved?.tag !== root.dataset.photoTag ||
    !Array.isArray(saved?.photos) ||
    !saved.photos.length ||
    saved.photos.length > 5
  )
    return;
  if (
    !saved.photos.every(
      (photo: PreviewPhoto) =>
        typeof photo?.src === "string" &&
        imageUrl(photo.src) === photo.src &&
        typeof photo.thumbnail === "string" &&
        imageUrl(photo.thumbnail) === photo.thumbnail &&
        typeof photo.title === "string" &&
        typeof photo.description === "string",
    )
  )
    return;
  renderHomePhotos(root, saved.photos);
}

export function initHomePhotos(root: HTMLElement, signal?: AbortSignal) {
  const list = root.querySelector<HTMLElement>("[data-home-photo-list]")!;
  const page = document.documentElement;
  const tag = root.dataset.photoTag!;
  const pageUrl = location.pathname + location.search;
  const releaseSpace = () => {
    delete page.dataset.homePhotosRestoring;
    page.style.removeProperty("--restored-home-photos-height");
    window.removeEventListener("resize", releaseSpace);
  };
  if (page.dataset.homePhotosRestoring) window.addEventListener("resize", releaseSpace, { signal });
  let request: AbortController | undefined;
  // On Back the entry may have restored its previous public preview before mount.
  let loaded = !root.hidden;
  if (loaded) releaseSpace();
  let opening = false;
  let active = true;

  async function load() {
    if (loaded || request) return;
    const current = new AbortController();
    request = current;
    try {
      const photos = await loadHomePhotos(tag, current.signal);
      if (!active || request !== current) return;
      renderHomePhotos(root, photos);
      loaded = true;
      if (location.pathname + location.search === pageUrl) rememberPreview(tag, photos);
    } catch {
      // An unavailable optional preview leaves the rest of the homepage untouched.
      if (request === current) delete root.dataset.photoPending;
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
      const viewer = createImageViewer(slides, trigger, { index: cards.indexOf(trigger) }, signal);
      if (slides.length > 1) installImageThumbnails(viewer, slides);
      viewer.init();
    } catch {
      if (active && trigger.isConnected) location.assign(trigger.href);
    } finally {
      opening = false;
      trigger.removeAttribute("aria-busy");
    }
  });

  const deactivate = () => {
    active = false;
    request?.abort();
    request = undefined;
  };
  signal?.addEventListener(
    "abort",
    () => {
      deactivate();
      releaseSpace();
    },
    { once: true },
  );
  window.addEventListener("pagehide", deactivate, { signal });
  window.addEventListener(
    "pageshow",
    () => {
      active = true;
      void load();
    },
    { signal },
  );
  void load();
}
