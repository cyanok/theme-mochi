/** Only range and an optional reading anchor belong to this history entry, never content. */
export function browseProgress(key: string, scope: string, list: HTMLElement, attribute: string) {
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
  let disposed = false;
  const entries = () => [...list.querySelectorAll<HTMLElement>(`[${attribute}]`)];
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
    anchor = item
      ? { id: item.getAttribute(attribute)!, offset: item.getBoundingClientRect().top }
      : undefined;
    write();
  }
  // Native restoration is left alone; at most one final correction follows asynchronous append.
  // Any deliberate interaction wins over that correction, including dragging the scrollbar.
  const interact = () => {
    positioning = false;
  };
  for (const event of ["wheel", "touchstart", "pointerdown", "keydown"])
    window.addEventListener(event, interact, { passive: true });
  window.addEventListener("scroll", remember, { passive: true });
  window.addEventListener("pagehide", remember);
  return {
    target: depth,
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
        const item = entries().find((node) => node.getAttribute(attribute) === anchor!.id);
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
      for (const event of ["wheel", "touchstart", "pointerdown", "keydown"])
        window.removeEventListener(event, interact);
      window.removeEventListener("scroll", remember);
      window.removeEventListener("pagehide", remember);
    },
  };
}
