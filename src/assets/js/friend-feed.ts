import { browseProgress } from "./browse-progress";
import { onPageMount } from "./page-lifecycle";

interface FeedItem {
  id: string;
  linkName: string;
  title?: string;
  url?: string;
  authorUrl?: string;
  authorLogo?: string;
  summary?: string;
  publishedAt: string;
}

interface FeedPage {
  items: FeedItem[];
  hasNext: boolean;
  nextBeforePublishedAt?: string;
  nextBeforeId?: string;
}

const endpoint = "/apis/api.link.halo.run/v1alpha1/linkfeeds";

function articleUrl(value?: string) {
  if (!value || !/^https?:\/\//i.test(value)) return;
  try {
    return new URL(value);
  } catch {
    return undefined;
  }
}

function mountFeed(root: HTMLElement, signal: AbortSignal) {
  const list = root.querySelector<HTMLElement>("[data-feed-days]")!;
  const notice = root.querySelector<HTMLElement>("[data-feed-notice]")!;
  const button = root.querySelector<HTMLButtonElement>("[data-feed-more]")!;
  const status = root.querySelector<HTMLElement>("[data-feed-status]")!;
  const labels = root.dataset;
  const ids = new Set(
    [...list.querySelectorAll<HTMLElement>("[data-feed-id]")].map((row) => row.dataset.feedId),
  );
  if (!ids.size) {
    // The Finder deliberately returns the same empty page for closed and empty feeds.
    void fetch(endpoint + "?limit=1", { signal, credentials: "omit", cache: "no-store" })
      .then(async (response) => {
        if (response.status === 404) return labels.closed;
        if (response.ok && !((await response.json()) as FeedPage).items.length) return labels.empty;
        return undefined;
      })
      .then((message) => {
        if (message && !signal.aborted) notice.textContent = message;
      })
      .catch(() => {});
    return;
  }
  const hideBrokenLogo = (event: Event) => {
    if (event.target instanceof HTMLImageElement) event.target.removeAttribute("src");
  };
  list.addEventListener("error", hideBrokenLogo, { capture: true, signal });
  for (const image of list.querySelectorAll<HTMLImageElement>("img[src]"))
    if (image.complete && !image.naturalWidth) image.removeAttribute("src");

  const progress = browseProgress(
    "mochiFriendFeed",
    location.pathname + location.search,
    list,
    "data-feed-id",
  );
  signal.addEventListener("abort", () => progress.dispose(), { once: true });
  const moreLabel = button.textContent;
  let beforeDate = labels.nextDate;
  let beforeId = labels.nextId;
  let depth = 1;
  let busy = false;
  const blueprint = root.querySelector<HTMLTemplateElement>("[data-feed-entry-template]")?.content
    .firstElementChild;
  const sites = new Map(
    [
      ...(root
        .querySelector<HTMLTemplateElement>("[data-feed-sites]")
        ?.content.querySelectorAll<HTMLElement>("[data-site]") ?? []),
    ].map((site) => [site.dataset.site, site.textContent]),
  );
  const locale = document.documentElement.lang || "zh-CN";
  const timeZone = labels.timeZone === "Z" ? "UTC" : labels.timeZone;
  const timestamp = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const shortDate = new Intl.DateTimeFormat(locale, { timeZone, month: "short", day: "numeric" });
  const fullDate = new Intl.DateTimeFormat(locale, {
    timeZone,
    year: "numeric",
    month: "short",
    day: "numeric",
  });
  const year = timestamp.formatToParts(new Date()).find((part) => part.type === "year")!.value;

  function append(item: FeedItem) {
    if (ids.has(item.id) || !blueprint) return;
    const instant = new Date(item.publishedAt);
    const parts = Object.fromEntries(
      timestamp.formatToParts(instant).map(({ type, value }) => [type, value]),
    );
    const day = `${parts.year}-${parts.month}-${parts.day}`;
    let section = list.lastElementChild as HTMLElement | null;
    if (section?.dataset.day !== day) {
      section = document.createElement("section");
      section.className = "feed-day";
      section.dataset.day = day;
      const heading = document.createElement("h2");
      heading.className = "feed-date";
      const date = document.createElement("time");
      date.dateTime = day;
      date.textContent = (day.startsWith(year) ? shortDate : fullDate).format(instant);
      heading.append(date);
      const entries = document.createElement("div");
      entries.className = "feed-entries";
      section.append(heading, entries);
      list.append(section);
    }
    const row = blueprint.cloneNode(true) as HTMLElement;
    row.dataset.feedId = item.id;
    const url = articleUrl(item.url);
    const title = row.querySelector("h3 a")!;
    if (url) title.setAttribute("href", url.href);
    title.textContent = item.title?.trim() || labels.untitled!;
    row.querySelector(".feed-source")!.textContent =
      sites.get(item.linkName) || articleUrl(item.authorUrl)?.host || url?.host || labels.source!;
    if (item.authorLogo && /^(?:https?:\/\/|\/).+/i.test(item.authorLogo))
      row.querySelector("img")!.src = item.authorLogo;
    const time = row.querySelector("time")!;
    time.dateTime = item.publishedAt;
    time.textContent = `${parts.hour}:${parts.minute}`;
    row.querySelector(".feed-excerpt")!.textContent = item.summary?.trim() ?? "";
    section.lastElementChild!.append(row);
    ids.add(item.id);
    return row;
  }

  async function load(manual: boolean) {
    if (signal.aborted || busy || !beforeDate || !beforeId) return false;
    busy = true;
    button.setAttribute("aria-disabled", "true");
    button.textContent = labels.loading!;
    status.textContent = "";
    const query = new URLSearchParams({ limit: "12", beforePublishedAt: beforeDate, beforeId });
    try {
      const response = await fetch(endpoint + "?" + query, {
        signal,
        credentials: "omit",
        cache: "no-store",
      });
      if (signal.aborted) return false;
      if (response.status === 404) {
        list.replaceChildren();
        notice.textContent = labels.closed!;
        notice.hidden = false;
        beforeId = undefined;
        depth = 1;
        progress.cancel(depth);
        return false;
      }
      if (!response.ok) throw new Error("Feed unavailable");
      const page = (await response.json()) as FeedPage;
      if (signal.aborted) return false;
      const added = page.items.map(append);
      const advanced = page.nextBeforePublishedAt !== beforeDate || page.nextBeforeId !== beforeId;
      beforeDate = page.hasNext && advanced ? page.nextBeforePublishedAt : undefined;
      beforeId = page.nextBeforeId;
      depth++;
      if (manual) {
        progress.save(depth);
        const row = added.find((entry) => entry);
        if (row) {
          const target = row.querySelector<HTMLElement>("h3 a[href]") ?? row;
          if (target === row) row.tabIndex = -1;
          target.focus({ preventScroll: true });
          row.scrollIntoView({ block: "nearest" });
        }
      }
      button.textContent = moreLabel;
      return true;
    } catch {
      if (!signal.aborted) {
        status.textContent = labels.error!;
        button.textContent = labels.retry!;
      }
      return false;
    } finally {
      busy = false;
      button.removeAttribute("aria-disabled");
      button.hidden = !beforeDate || !beforeId;
    }
  }
  button.hidden = !beforeDate || !beforeId;
  async function restore() {
    while (depth < progress.target && beforeDate && beforeId) {
      if (!(await load(false))) {
        // Keep the original depth and anchor so a retry can finish the return trip.
        return;
      }
    }
    if (!signal.aborted) await progress.finish(depth);
  }
  button.addEventListener(
    "click",
    () => {
      if (busy) return;
      if (depth < progress.target) void restore();
      else void load(true);
    },
    { signal },
  );
  void restore();
}

onPageMount((signal) => {
  const root = document.querySelector<HTMLElement>("[data-friend-feed]");
  if (root) mountFeed(root, signal);
});
