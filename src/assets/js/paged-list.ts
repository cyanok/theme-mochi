import { browseProgress } from "./browse-progress";

/** Append cards from the native nextUrl; pagination remains the no-script fallback. */
export function initPagedList(scope: ParentNode = document) {
  const root = scope.querySelector<HTMLElement>("[data-paged-list]");
  if (!root) return;
  root.querySelector<HTMLElement>(".load-more")!.hidden = false;
  const items = root.querySelector<HTMLElement>("[data-page-items]")!;
  const button = root.querySelector<HTMLButtonElement>("[data-load-more]")!;
  const status = root.querySelector<HTMLElement>("[data-page-status]")!;
  const label = button.textContent;
  const cancel = root.querySelector<HTMLButtonElement>("[data-cancel-restore]")!;
  const progress = browseProgress(
    "mochiPhotoProgress",
    location.pathname + location.search,
    items,
    "data-entry",
  );
  // A failed group change remounts the same readable DOM, including appended batches.
  let depth = Number(root.dataset.loadedDepth) || 1;
  let target = progress.target;
  let restoring = false;
  let revision = 0;
  let disposed = false;
  let next =
    root.dataset.nextPageUrl ??
    root.querySelector<HTMLAnchorElement>("[data-page-next]")?.href ??
    "";
  let loading = false;
  let auto = root.hasAttribute("data-auto-load");
  let controller: AbortController | undefined;
  const pages = new Set([location.href]);
  const names = new Set(
    [...items.querySelectorAll<HTMLElement>("[data-entry]")].map((item) => item.dataset.entry),
  );
  const observer =
    typeof IntersectionObserver === "function" && auto
      ? new IntersectionObserver(
          (entries) => {
            if (auto && entries.some((entry) => entry.isIntersecting)) void load(false);
          },
          { rootMargin: "300px" },
        )
      : undefined;
  async function load(manual: boolean) {
    if (loading || !next || disposed) return false;
    const current = revision;
    loading = true;
    button.disabled = true;
    root!.setAttribute("aria-busy", "true");
    status.textContent = "";
    button.textContent = (restoring ? status.dataset.restoring : status.dataset.loading) ?? label;
    controller = new AbortController();
    try {
      const url = new URL(next, location.href);
      if (url.origin !== location.origin || pages.has(url.href))
        throw new Error("Invalid next page");
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: "text/html" },
      });
      if (!response.ok || new URL(response.url).origin !== location.origin)
        throw new Error("Page unavailable");
      const document = new DOMParser().parseFromString(await response.text(), "text/html");
      if (current !== revision || controller.signal.aborted) return false;
      const page = document.querySelector<HTMLElement>("[data-paged-list]");
      if (!page || page.dataset.pagedList !== root!.dataset.pagedList)
        throw new Error("Unexpected page");
      const list = page.querySelector("[data-page-items]");
      if (!list) throw new Error("Missing cards");
      const candidates = [...list.children] as HTMLElement[];
      const href = page.querySelector<HTMLAnchorElement>("[data-page-next]")?.getAttribute("href");
      const following = href ? new URL(href, response.url).href : "";
      const appended: HTMLElement[] = [];
      for (const card of candidates) {
        const name = card.dataset.entry;
        if (!name || names.has(name)) continue;
        card.querySelectorAll("script").forEach((script) => script.remove());
        names.add(name);
        appended.push(card);
      }
      pages.add(url.href);
      next = following;
      if (next && pages.has(next)) next = "";
      root!.dataset.nextPageUrl = next;
      items.append(...appended);
      items.dispatchEvent(new Event("page-appended"));
      depth++;
      root!.dataset.loadedDepth = String(depth);
      progress.save(Math.max(depth, target));
      status.textContent = "";
      button.textContent = label;
      button.hidden = !next;
      if (manual && appended.length) {
        const target = appended[0].querySelector<HTMLElement>("a,button") ?? appended[0];
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: "nearest" });
      } else if (manual && !next) root!.focus({ preventScroll: true });
      // A full duplicate page must not cause automatic request loops.
      if (!next || !appended.length) {
        auto = false;
        observer?.disconnect();
      }
      return true;
    } catch (error) {
      if (current !== revision) return false;
      auto = false;
      observer?.disconnect();
      status.textContent = status.dataset.error ?? "";
      button.textContent = status.dataset.retry ?? "";
      if (error instanceof DOMException && error.name === "AbortError") status.textContent = "";
      return false;
    } finally {
      if (current === revision) {
        loading = false;
        button.disabled = false;
        root!.removeAttribute("aria-busy");
      }
    }
  }
  async function restore() {
    const current = revision;
    restoring = true;
    cancel.hidden = false;
    while (next && depth < target) {
      status.textContent = status.dataset.restoring ?? "";
      if (!(await load(false))) break;
      if (current !== revision) return;
    }
    if (current !== revision) return;
    restoring = false;
    cancel.hidden = true;
    if (!next || depth >= target) {
      target = depth;
      void progress.finish(depth);
    }
  }
  const stop = () => {
    revision++;
    controller?.abort();
    loading = false;
    restoring = false;
    target = depth;
    cancel.hidden = true;
    button.disabled = false;
    button.textContent = label;
    status.textContent = "";
    root!.removeAttribute("aria-busy");
    progress.cancel(depth);
  };
  cancel.addEventListener("click", stop);
  const click = () => {
    if (restoring) return;
    if (depth < target) void restore();
    else void load(true);
  };
  button.addEventListener("click", click);
  const navigation = root.querySelector<HTMLElement>(".plugin-page-navigation");
  if (navigation) navigation.hidden = true;
  if (next) observer?.observe(button);
  const hide = () => {
    revision++;
    controller?.abort();
    if (loading) button.textContent = status.dataset.retry ?? label;
    loading = false;
    restoring = false;
    button.disabled = false;
    cancel.hidden = true;
    root!.removeAttribute("aria-busy");
    observer?.disconnect();
  };
  const show = (event: PageTransitionEvent) => {
    if (!event.persisted) return;
    if (depth < target) void restore();
    else if (auto && next) observer?.observe(button);
  };
  window.addEventListener("pagehide", hide);
  window.addEventListener("pageshow", show);
  if (depth < target && next) void restore();
  else void progress.finish(depth);
  return () => {
    disposed = true;
    hide();
    progress.dispose();
    cancel.removeEventListener("click", stop);
    button.removeEventListener("click", click);
    window.removeEventListener("pagehide", hide);
    window.removeEventListener("pageshow", show);
  };
}

/** Grid row spans keep existing cards in place when the list grows. */
export function initMasonry(scope: ParentNode = document) {
  const list = scope.querySelector<HTMLElement>(".masonry-list");
  if (!list || typeof ResizeObserver !== "function") return;
  list.classList.add("is-masonry");
  const cards = new Map<Element, { height: number; span: number }>();
  const pending = new Map<Element, number>();
  let frame = 0;
  let gap = -1;
  const layout = (measurements: [Element, number][] = []) => {
    for (const [card, height] of measurements) cards.get(card)!.height = height;
    const nextGap = Number.parseFloat(getComputedStyle(list).columnGap) || 0;
    const changed = nextGap !== gap ? [...cards.keys()] : measurements.map(([card]) => card);
    gap = nextGap;
    // All geometry reads finish before writing spans; grid rows are 1px tall.
    for (const card of changed) {
      const size = cards.get(card)!;
      const span = Math.ceil(size.height + gap);
      if (span === size.span) continue;
      (card.parentElement as HTMLElement).style.gridRowEnd = `span ${span}`;
      size.span = span;
    }
  };
  const flush = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    layout([...pending]);
    pending.clear();
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(flush);
  };
  // Use observed border boxes, but defer writes to avoid ResizeObserver feedback loops.
  const observer = new ResizeObserver((entries) => {
    for (const entry of entries) {
      if (!cards.has(entry.target)) continue;
      pending.set(
        entry.target,
        entry.borderBoxSize[0]?.blockSize ?? entry.target.getBoundingClientRect().height,
      );
    }
    if (pending.size) schedule();
  });
  const observe = () => {
    const current = new Set<Element>();
    const added: Element[] = [];
    for (const item of list.children) {
      const card = item.firstElementChild;
      if (!card) continue;
      current.add(card);
      if (!cards.has(card)) {
        cards.set(card, { height: 0, span: 0 });
        added.push(card);
        observer.observe(card, { box: "border-box" });
      }
    }
    for (const card of cards.keys()) {
      if (current.has(card)) continue;
      observer.unobserve(card);
      cards.delete(card);
      pending.delete(card);
    }
    // Keep appended cards laid out before the caller restores focus or scrolls to them.
    for (const card of added) pending.set(card, card.getBoundingClientRect().height);
    flush();
  };
  observe();
  list.addEventListener("page-appended", observe);
  window.addEventListener("resize", schedule);
  return () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
    pending.clear();
    cards.clear();
    list.removeEventListener("page-appended", observe);
    window.removeEventListener("resize", schedule);
  };
}
