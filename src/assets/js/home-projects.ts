/** Native scrolling keeps touch, trackpad and focused links usable without a carousel dependency. */
export function initHomeProjects(root: HTMLElement, signal?: AbortSignal) {
  const list = root.querySelector<HTMLElement>(".home-projects-grid")!;
  const controls = root.querySelector<HTMLElement>(".home-project-controls")!;
  const previous = controls.querySelector<HTMLButtonElement>("[data-project-previous]")!;
  const next = controls.querySelector<HTMLButtonElement>("[data-project-next]")!;
  const cards = [...list.querySelectorAll<HTMLElement>(".home-project-card")];
  if (!cards.length) return;

  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const update = () => {
    const end = list.scrollWidth - list.clientWidth;
    controls.hidden = end <= 1;
    previous.disabled = list.scrollLeft <= 1;
    next.disabled = list.scrollLeft >= end - 1;
  };
  const move = (direction: number) => {
    const step = cards.length > 1 ? cards[1].offsetLeft - cards[0].offsetLeft : list.clientWidth;
    list.scrollBy({
      left: direction * step,
      behavior:
        reduced.matches || document.documentElement.dataset.motion === "reduced"
          ? "instant"
          : "smooth",
    });
  };
  previous.addEventListener("click", () => move(-1));
  next.addEventListener("click", () => move(1));
  list.addEventListener("scroll", update, { passive: true });
  const observer = new ResizeObserver(update);
  observer.observe(list);
  update();
  // Native navigation may restore this document from the back-forward cache.
  signal?.addEventListener("abort", () => observer.disconnect(), { once: true });
  window.addEventListener("pagehide", () => observer.disconnect(), { signal });
  window.addEventListener(
    "pageshow",
    () => {
      observer.observe(list);
      update();
    },
    { signal },
  );
}
