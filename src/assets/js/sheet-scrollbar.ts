/** A persistent scroll position for browsers that fade native overlay scrollbars. */
export function mountSheetScrollbar(scroller: HTMLElement) {
  const track = scroller.ownerDocument.createElement("span");
  track.className = "sheet-scrollbar";
  track.setAttribute("aria-hidden", "true");
  track.hidden = true;
  scroller.after(track);

  function update() {
    const { clientHeight, scrollHeight, scrollTop } = scroller;
    const range = scrollHeight - clientHeight;
    track.hidden = clientHeight === 0 || range <= 1;
    if (track.hidden) return;
    const size = Math.max(0.06, clientHeight / scrollHeight);
    const fraction = Math.min(1, Math.max(0, scrollTop / range));
    track.style.setProperty("--sheet-thumb-size", `${size * 100}%`);
    track.style.setProperty("--sheet-thumb-top", `${fraction * (1 - size) * 100}%`);
  }

  scroller.addEventListener("scroll", update, { passive: true });
  new ResizeObserver(update).observe(scroller);
  new MutationObserver(update).observe(scroller, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["hidden"],
  });
}
