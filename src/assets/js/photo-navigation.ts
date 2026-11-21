/** Only the gallery results change; native links remain the no-script fallback. */
export function initPhotoNavigation(root: HTMLElement, mount: () => () => void) {
  const status = root.querySelector<HTMLElement>("[data-photo-status]")!;
  const filters = root.querySelector<HTMLElement>(".plugin-filters")!;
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
    { passive: false },
  );
  let dispose = mount();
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
  async function navigate(url: URL, push: boolean, fromPagination = false) {
    request?.abort();
    // Stop old range restoration immediately, while keeping the old cards readable.
    dispose();
    const controller = new AbortController();
    request = controller;
    root.setAttribute("aria-busy", "true");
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
      if (controller.signal.aborted) return;
      results.querySelectorAll("script").forEach((script) => script.remove());
      root.querySelector("[data-photo-results]")!.replaceWith(results);
      if (push) history.pushState(null, "", resolved);
      else if (resolved.href !== location.href) history.replaceState(history.state, "", resolved);
      selectGroup();
      dispose = mount();
      status.textContent = "";
      // A pagination link was replaced; move keyboard focus into the new results.
      if (push && document.activeElement === document.body) results.focus({ preventScroll: true });
      if (fromPagination) results.scrollIntoView({ block: "start", behavior: "instant" });
    } catch {
      if (controller.signal.aborted) return;
      if (!push) location.assign(url.href);
      else {
        dispose = mount();
        status.textContent = status.dataset.error ?? "";
      }
    } finally {
      if (request === controller) root.removeAttribute("aria-busy");
    }
  }
  root.addEventListener("click", (event) => {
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
    if (url.origin !== location.origin || url.pathname !== location.pathname) return;
    event.preventDefault();
    void navigate(url, true, Boolean(link.closest(".plugin-page-navigation")));
  });
  window.addEventListener("popstate", () => void navigate(new URL(location.href), false));
  window.addEventListener("pagehide", () => request?.abort());
}
