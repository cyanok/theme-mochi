import { clearNavigationMotion, showNavigationMotion } from "./navigation-motion";

/** Only the gallery results change; native links remain the no-script fallback. */
export function initPhotoNavigation(
  root: HTMLElement,
  mount: () => () => void,
  signal?: AbortSignal,
) {
  const status = root.querySelector<HTMLElement>("[data-photo-status]")!;
  const filters = root.querySelector<HTMLElement>(".plugin-filters")!;
  const pathname = location.pathname;
  const leaving = () => root.hasAttribute("data-photo-leaving") || location.pathname !== pathname;
  let rendered = location.pathname + location.search;
  filters.addEventListener(
    "wheel",
    (event) => {
      if (event.ctrlKey) return;
      // Keep wheel gestures inside the group strip, including either boundary.
      event.preventDefault();
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? filters.clientWidth : 1;
      filters.scrollLeft += delta * unit;
    },
    { passive: false, signal },
  );
  let dispose: (() => void) | undefined = mount();
  const stop = () => {
    dispose?.();
    dispose = undefined;
  };
  let request: AbortController | undefined;
  const selectGroup = () => {
    const group = new URL(location.href).searchParams.get("group") ?? "";
    root.querySelectorAll<HTMLAnchorElement>(".plugin-filters a").forEach((link) => {
      if ((new URL(link.href).searchParams.get("group") ?? "") === group)
        link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
  };
  selectGroup();
  async function navigate(url: URL, link?: HTMLAnchorElement) {
    request?.abort();
    clearNavigationMotion();
    // Stop old range restoration immediately, while keeping the old cards readable.
    stop();
    const controller = new AbortController();
    request = controller;
    const groupLink = link && filters.contains(link) ? link : undefined;
    const timer =
      groupLink &&
      window.setTimeout(() => {
        if (!leaving()) groupLink.setAttribute("aria-busy", "true");
      }, 300);
    const clearHint = () => {
      window.clearTimeout(timer);
      groupLink?.removeAttribute("aria-busy");
    };
    controller.signal.addEventListener("abort", clearHint, { once: true });
    root.setAttribute("aria-busy", "true");
    status.classList.add("sr-only");
    status.textContent = "";
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: "text/html" },
      });
      const resolved = new URL(response.url);
      if (!response.ok || resolved.origin !== location.origin || resolved.pathname !== url.pathname)
        throw new Error("Gallery unavailable");
      const page = new DOMParser().parseFromString(await response.text(), "text/html");
      const results = page.querySelector<HTMLElement>("[data-photo-results]");
      if (!results?.querySelector("[data-page-items]")) throw new Error("Missing gallery");
      if (controller.signal.aborted || leaving()) return;
      results.querySelectorAll("script").forEach((script) => script.remove());
      root.querySelector("[data-photo-results]")!.replaceWith(results);
      if (link) history.pushState(null, "", resolved);
      else if (resolved.href !== location.href) history.replaceState(history.state, "", resolved);
      rendered = location.pathname + location.search;
      root.dispatchEvent(new Event("mochi:photo-route", { bubbles: true }));
      selectGroup();
      dispose = mount();
      if (groupLink) {
        const selected = filters.querySelector('[aria-current="page"]')?.textContent;
        if (selected) status.textContent = status.dataset.selected!.replace("{0}", () => selected);
      }
      // A pagination link was replaced; move keyboard focus into the new results.
      if (link && document.activeElement === document.body) results.focus({ preventScroll: true });
      if (link && !groupLink) results.scrollIntoView({ block: "start", behavior: "instant" });
      if (link && !url.hash) showNavigationMotion(results);
    } catch {
      if (controller.signal.aborted || leaving()) return;
      if (!link) location.assign(url.href);
      else {
        dispose = mount();
        status.classList.remove("sr-only");
        status.textContent = status.dataset.error ?? "";
      }
    } finally {
      if (request === controller) {
        clearHint();
        root.removeAttribute("aria-busy");
        request = undefined;
      }
    }
  }
  root.addEventListener(
    "click",
    (event) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const link = (event.target as Element).closest<HTMLAnchorElement>(
        ".plugin-filters a, .plugin-page-navigation a",
      );
      if (!link || link.target || link.hasAttribute("download")) return;
      const url = new URL(link.href);
      if (url.origin !== location.origin || url.pathname !== pathname) return;
      event.preventDefault();
      if (!leaving()) void navigate(url, link);
    },
    { signal },
  );
  window.addEventListener(
    "popstate",
    () => {
      if (leaving()) request?.abort();
      else if (location.pathname + location.search !== rendered)
        void navigate(new URL(location.href));
    },
    { signal },
  );
  window.addEventListener("pagehide", () => request?.abort(), { signal });
  signal?.addEventListener(
    "abort",
    () => {
      request?.abort();
      stop();
    },
    { once: true },
  );
}
