export function initPageGeometry() {
  const root = document.documentElement;
  const commentBody = document.querySelector<HTMLElement>(".comment-body");
  const component = commentBody?.querySelector<HTMLElement>("comment-widget, comment-next");
  const reserved = Number.parseFloat(root.style.getPropertyValue("--restored-comment-body-height"));
  if (commentBody && component && reserved > 0) {
    // The old height is only a scroll-restoration aid, not a minimum for later pages.
    // Observe the public host without reading the plugin's private tree or lifecycle.
    const release = () => {
      root.style.removeProperty("--restored-comment-body-height");
      observer.disconnect();
      commentBody.removeEventListener("click", release);
    };
    const observer = new ResizeObserver(() => {
      if (component.getBoundingClientRect().height >= reserved - 1) release();
    });
    observer.observe(component);
    // Native pagination, sorting and keyboard-activated buttons emit composed clicks.
    // Release after activation so shrinking data cannot leave the old page's blank area.
    commentBody.addEventListener("click", release);
  }
  // Keep layout dimensions and the header appearance; the browser owns the scroll position.
  function rememberPageGeometry() {
    const state = history.state;
    if (state !== null && (typeof state !== "object" || Array.isArray(state))) return;
    const cover = document.querySelector<HTMLImageElement>(".post-cover");
    const geometry = {
      width: innerWidth,
      height: root.scrollHeight,
      scrolled: scrollY > 0,
      backTop: scrollY > 400,
      commentBodyHeight:
        document.querySelector(".comment-body")?.getBoundingClientRect().height ?? 0,
      homePhotosHeight:
        document.querySelector("[data-home-photos]")?.getBoundingClientRect().height ?? 0,
      coverRatio:
        cover?.naturalWidth && cover.naturalHeight ? cover.naturalWidth / cover.naturalHeight : 0,
    };
    if (JSON.stringify(state?.mochiScroll) === JSON.stringify(geometry)) return;
    try {
      history.replaceState({ ...state, mochiScroll: geometry }, "");
    } catch {
      // Native navigation remains available when history updates are restricted.
    }
  }
  new ResizeObserver(rememberPageGeometry).observe(document.body);
  rememberPageGeometry();
  window.addEventListener("pagehide", rememberPageGeometry);
  function updateScroll() {
    if (
      history.state?.mochiScroll?.scrolled !== scrollY > 0 ||
      history.state?.mochiScroll?.backTop !== scrollY > 400
    )
      rememberPageGeometry();
  }

  return { updateScroll };
}
