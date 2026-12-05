/** Only range and an optional reading anchor belong to this history entry, never content. */
export function browseProgress(
  key: string,
  scope: string,
  list: HTMLElement,
  attribute: string,
  fallback?: HTMLElement,
) {
  const entryUrl = location.pathname + location.search;
  const saved = history.state?.[key];
  const valid = saved?.scope === scope && Number.isSafeInteger(saved.depth) && saved.depth > 0;
  let depth = valid ? saved.depth : 1;
  let anchor: { id: string; offset: number } | undefined =
    valid && typeof saved.anchor?.id === "string" && Number.isFinite(saved.anchor.offset)
      ? saved.anchor
      : undefined;
  let restoring = valid;
  let positioning = valid && Boolean(anchor) && !location.hash;
  let keepFallbackInView = false;
  let disposed = false;
  const entries = () => {
    const items = [...list.querySelectorAll<HTMLElement>(`[${attribute}]`)];
    if (fallback) items.push(fallback);
    return items;
  };
  const idOf = (node: HTMLElement) =>
    node === fallback ? `#${node.id}` : node.getAttribute(attribute)!;
  function write() {
    if (disposed || location.pathname + location.search !== entryUrl) return;
    const state = history.state;
    if (state !== null && (typeof state !== "object" || Array.isArray(state))) return;
    try {
      history.replaceState({ ...state, [key]: { scope, depth, anchor } }, "");
    } catch {}
  }
  function remember() {
    if (disposed || restoring) return;
    const top = document.querySelector(".site-header")?.getBoundingClientRect().bottom ?? 0;
    const item = entries().find((node) => {
      const rect = node.getBoundingClientRect();
      return rect.bottom > top && rect.top < innerHeight;
    });
    anchor = item ? { id: idOf(item), offset: item.getBoundingClientRect().top } : undefined;
    write();
  }
  // Native restoration is left alone; at most one final correction follows asynchronous append.
  // Any deliberate interaction wins over that correction, including dragging the scrollbar.
  const interact = () => {
    positioning = false;
    keepFallbackInView = false;
  };
  const onFallbackJump = () => {
    // An explicit jump takes precedence over the previous reading anchor.
    positioning = false;
    keepFallbackInView = true;
  };
  fallback?.addEventListener("mochi:reading-anchor", onFallbackJump);
  for (const event of ["wheel", "touchstart", "pointerdown", "keydown"])
    window.addEventListener(event, interact, { passive: true });
  window.addEventListener("scroll", remember, { passive: true });
  window.addEventListener("pagehide", remember);
  return {
    target: depth,
    keepFallbackPosition(update: () => void) {
      const target = keepFallbackInView ? fallback : undefined;
      const top = target?.getBoundingClientRect().top;
      update();
      if (!target || top === undefined) return;
      const shift = target.getBoundingClientRect().top - top;
      if (shift) window.scrollBy({ top: shift, behavior: "instant" });
    },
    save(value: number) {
      depth = value;
      write();
    },
    async finish(value: number) {
      depth = value;
      if (positioning)
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
      if (disposed) return;
      if (positioning && anchor) {
        const item = entries().find((node) => idOf(node) === anchor!.id);
        if (item)
          window.scrollBy({
            top: item.getBoundingClientRect().top - anchor.offset,
            behavior: "instant",
          });
      }
      positioning = false;
      restoring = false;
      remember();
    },
    cancel(value: number) {
      positioning = false;
      restoring = false;
      depth = value;
      remember();
    },
    dispose() {
      remember();
      disposed = true;
      fallback?.removeEventListener("mochi:reading-anchor", onFallbackJump);
      for (const event of ["wheel", "touchstart", "pointerdown", "keydown"])
        window.removeEventListener(event, interact);
      window.removeEventListener("scroll", remember);
      window.removeEventListener("pagehide", remember);
    },
  };
}
