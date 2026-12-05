import {
  calendarDate,
  createStatisticsLoader,
  writingMonths,
  type PostStatistics,
  type WritingPost,
} from "./post-statistics";

export function mountWritingCard(root: HTMLElement, signal: AbortSignal) {
  const statistics = createStatisticsLoader(root.dataset.today!);
  initWritingCard(root, statistics.load, signal);
  signal.addEventListener("abort", statistics.cancel, { once: true });
  window.addEventListener("pagehide", statistics.cancel, { signal });
}

export function initWritingCard(
  root: HTMLElement,
  loadStatistics: () => Promise<PostStatistics>,
  signal?: AbortSignal,
) {
  const grid = root.querySelector<HTMLElement>("[data-writing-grid]")!;
  const content = root.querySelector<HTMLElement>("[data-writing-content]")!;
  const status = root.querySelector<HTMLElement>("[data-writing-status]")!;
  const retry = root.querySelector<HTMLButtonElement>("[data-writing-retry]")!;
  const tooltip = root.querySelector<HTMLElement>(".writing-tooltip")!;
  const panel = root.querySelector<HTMLElement>(".writing-popover")!;
  const bridge = root.querySelector<HTMLElement>(".writing-bridge")!;
  const list = panel.querySelector<HTMLUListElement>("[data-writing-list]")!;
  const closeButton = panel.querySelector<HTMLButtonElement>("[data-writing-close]")!;
  const today = root.dataset.today!;
  const locale = document.documentElement.lang || "zh-CN";
  const number = new Intl.NumberFormat(locale);
  const monthName = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" });
  const message = (key: string) => root.dataset[key] ?? "";
  const countText = (count: number) => message("count").replace("%count%", number.format(count));
  let active: HTMLButtonElement | undefined;
  let pinned = false;
  let suppressFocus = false;
  let expandTimer: ReturnType<typeof setTimeout> | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let pending = false;
  let resumeAfterLoad = false;
  let positionedScrollY = 0;

  function clearTimers() {
    clearTimeout(expandTimer);
    clearTimeout(closeTimer);
  }

  function close(restoreFocus = false) {
    clearTimers();
    const previous = active;
    active?.setAttribute("aria-expanded", "false");
    active?.removeAttribute("aria-describedby");
    active = undefined;
    pinned = false;
    panel.hidePopover();
    bridge.hidePopover();
    tooltip.hidePopover();
    panel.hidden = true;
    bridge.hidden = true;
    tooltip.hidden = true;
    if (restoreFocus && previous && document.activeElement !== previous) {
      suppressFocus = true;
      previous.focus({ preventScroll: true });
      suppressFocus = false;
    }
  }

  function place(element: HTMLElement, button: HTMLButtonElement) {
    element.hidden = false;
    element.showPopover();
    const anchor = button.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    const height = window.innerHeight;
    element.style.left = `${Math.max(12, Math.min(width - box.width - 12, anchor.left + anchor.width / 2 - box.width / 2))}px`;
    const above = anchor.top - box.height - 8;
    element.style.top = `${Math.max(12, Math.min(height - box.height - 12, above >= 12 ? above : anchor.bottom + 8))}px`;
    positionedScrollY = window.scrollY;
  }

  function summary(button: HTMLButtonElement, label: string) {
    if (pinned || (active === button && !panel.hidden)) return;
    close();
    active = button;
    tooltip.textContent = label;
    button.setAttribute("aria-describedby", tooltip.id);
    place(tooltip, button);
  }

  function details(
    button: HTMLButtonElement,
    period: string,
    posts: WritingPost[],
    focus: boolean,
  ) {
    clearTimers();
    active?.setAttribute("aria-expanded", "false");
    active?.removeAttribute("aria-describedby");
    active = button;
    pinned = focus;
    tooltip.hidePopover();
    tooltip.hidden = true;
    button.setAttribute("aria-expanded", "true");
    panel.querySelector("h3")!.textContent = period;
    panel.querySelector("[data-writing-count]")!.textContent = countText(posts.length);
    list.replaceChildren();
    for (const post of posts) {
      const item = document.createElement("li");
      const link = document.createElement("a");
      const url = new URL(post.href, location.href);
      // Titles are text, and only web permalinks become navigable links.
      if (post.href && ["http:", "https:"].includes(url.protocol)) {
        link.href = url.href;
        link.dataset.readingEntry = "home-writing";
        link.dataset.writingPeriod = button.dataset.writingPeriod;
      }
      link.textContent = post.title;
      const date = document.createElement("time");
      date.dateTime = post.date;
      date.textContent = post.date.slice(5).replace("-", "/");
      item.append(date, link);
      list.append(item);
    }
    if (!posts.length) {
      const empty = document.createElement("li");
      empty.className = "writing-empty";
      empty.textContent = message("empty");
      list.append(empty);
    }
    place(panel, button);
    // Cover the gap above/below the anchor: neighbouring cells must not steal
    // pointerenter while the visitor crosses into the article list.
    const anchor = button.getBoundingClientRect();
    const box = panel.getBoundingClientRect();
    const top = box.bottom <= anchor.top ? box.bottom - 1 : anchor.bottom - 1;
    const bottom = box.bottom <= anchor.top ? anchor.top + 1 : box.top + 1;
    bridge.style.left = `${anchor.left}px`;
    bridge.style.width = `${anchor.width}px`;
    bridge.style.top = `${top}px`;
    bridge.style.height = `${Math.max(0, bottom - top)}px`;
    bridge.hidden = bottom <= top;
    if (!bridge.hidden) bridge.showPopover();
    if (focus) closeButton.focus({ preventScroll: true });
  }

  function deferClose() {
    clearTimeout(expandTimer);
    clearTimeout(closeTimer);
    if (!pinned && !panel.contains(document.activeElement))
      closeTimer = setTimeout(() => close(), 160);
  }

  function render(data: PostStatistics) {
    // Keep a restored post at its current offset if the localized totals change height.
    const entry = document.querySelector<HTMLElement>(
      ".home-writing-entry[data-reading-return-focus]:focus",
    );
    const before = entry?.getBoundingClientRect();
    const months = writingMonths(today);
    const buttons: HTMLButtonElement[] = [];
    grid.replaceChildren();
    months.forEach(({ month, blocks }) => {
      const column = document.createElement("div");
      column.className = "writing-month";
      const label = document.createElement("span");
      label.textContent = monthName.format(calendarDate(`${month}-01`));
      column.append(label);
      for (const block of blocks) {
        const end = block.end < today ? block.end : today;
        const posts = data.writing.filter((post) => post.date >= block.start && post.date <= end);
        const future = block.start > today;
        const period = `${block.start} — ${future ? block.end : end}`;
        const text = `${period} · ${future ? message("future") : countText(posts.length)}`;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "writing-cell";
        button.dataset.writingPeriod = block.start;
        button.dataset.level = String(Math.min(posts.length, 4));
        button.setAttribute("aria-label", text);
        button.setAttribute("aria-haspopup", "dialog");
        button.setAttribute("aria-controls", panel.id);
        button.setAttribute("aria-expanded", "false");
        button.disabled = future;
        button.tabIndex = -1;
        if (!future) buttons.push(button);
        button.addEventListener("pointerenter", (event) => {
          if (event.pointerType === "touch" || pinned) return;
          summary(button, text);
          clearTimeout(expandTimer);
          expandTimer = setTimeout(() => details(button, period, posts, false), 700);
        });
        button.addEventListener("pointerleave", deferClose);
        button.addEventListener("focus", () => {
          buttons.forEach((cell) => {
            cell.tabIndex = cell === button ? 0 : -1;
          });
          if (!suppressFocus && !button.hasAttribute("data-reading-return-focus"))
            summary(button, text);
        });
        button.addEventListener("click", () => details(button, period, posts, true));
        button.addEventListener("keydown", (event) => {
          const moves: Record<string, number> = {
            ArrowLeft: -4,
            ArrowRight: 4,
            ArrowUp: -1,
            ArrowDown: 1,
          };
          if (event.key in moves || event.key === "Home" || event.key === "End") {
            event.preventDefault();
            const index =
              event.key === "Home"
                ? 0
                : event.key === "End"
                  ? buttons.length - 1
                  : buttons.indexOf(button) + moves[event.key];
            close();
            buttons[Math.max(0, Math.min(buttons.length - 1, index))].focus();
          } else if (event.key === "Tab" && !event.shiftKey && active === button && !panel.hidden) {
            event.preventDefault();
            pinned = true;
            closeButton.focus();
          }
        });
        column.append(button);
      }
      grid.append(column);
    });
    buttons.at(-1)!.tabIndex = 0;
    const totals = {
      total: data.total,
      visits: data.visits,
      days: new Set(data.writing.map((post) => post.date)).size,
    };
    for (const [key, value] of Object.entries(totals)) {
      const node = root.querySelector<HTMLElement>(`[data-writing-${key}]`)!;
      node.dataset.count = String(value);
      node.dataset.countFormat = "MOCHI_COUNT";
      node.textContent = number.format(value);
    }
    status.textContent = message("summary").replace("%count%", number.format(data.writing.length));
    root.querySelector(".writing-help")!.setAttribute("title", `${months[0].month}-01 — ${today}`);
    content.removeAttribute("aria-hidden");
    if (entry && before && before.bottom > 0 && before.top < innerHeight) {
      const shift = entry.getBoundingClientRect().top - before.top;
      if (shift) window.scrollBy({ top: shift, behavior: "instant" });
    }
    root.dispatchEvent(new Event("mochi:writing-ready"));
  }

  async function load() {
    if (pending || root.dataset.state === "complete") return;
    pending = true;
    root.dataset.state = "loading";
    root.setAttribute("aria-busy", "true");
    status.textContent = message("loading");
    retry.hidden = true;
    content.hidden = false;
    try {
      const data = await loadStatistics();
      if (signal?.aborted) return;
      render(data);
      root.dataset.state = "complete";
    } catch (error) {
      const aborted = error instanceof Error && error.name === "AbortError";
      root.dataset.state = aborted ? "idle" : "error";
      status.textContent = message(aborted ? "loading" : "error");
      retry.hidden = aborted;
      content.hidden = !aborted;
    } finally {
      pending = false;
      root.setAttribute("aria-busy", "false");
      // A cached document can resume before its aborted request has settled.
      const resume = resumeAfterLoad;
      resumeAfterLoad = false;
      if (resume && root.dataset.state === "idle") void load();
    }
  }
  panel.addEventListener("pointerenter", () => clearTimeout(closeTimer));
  panel.addEventListener("pointerleave", deferClose);
  bridge.addEventListener("pointerenter", () => clearTimeout(closeTimer));
  bridge.addEventListener("pointerleave", deferClose);
  closeButton.addEventListener("click", () => close(true));
  retry.addEventListener("click", () => void load());
  root.addEventListener("focusout", (event) => {
    if (!root.contains(event.relatedTarget as Node | null)) close();
  });
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (active && !active.contains(event.target as Node) && !panel.contains(event.target as Node))
        close();
    },
    { signal },
  );
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape" && active) {
        event.preventDefault();
        close(true);
      }
    },
    { signal },
  );
  window.addEventListener("resize", () => close(), { signal });
  window.addEventListener(
    "scroll",
    (event) => {
      // A restored viewport can deliver its scroll event after the popover opens.
      if (
        (event.target === document || event.target === window) &&
        window.scrollY === positionedScrollY
      )
        return;
      if (!(event.target instanceof Node) || !panel.contains(event.target)) close();
    },
    { passive: true, capture: true, signal },
  );
  signal?.addEventListener("abort", () => close(), { once: true });
  window.addEventListener(
    "pagehide",
    () => {
      resumeAfterLoad = false;
      close();
    },
    { signal },
  );
  window.addEventListener(
    "pageshow",
    (event) => {
      if (!event.persisted) return;
      if (pending) resumeAfterLoad = true;
      else if (root.dataset.state === "idle") void load();
    },
    { signal },
  );
  void load();
}
