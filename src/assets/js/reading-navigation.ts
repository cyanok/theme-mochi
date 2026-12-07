import SwupAccessibilityPlugin from "@swup/a11y-plugin";
import SwupHeadPlugin from "@swup/head-plugin";
import SwupProgressPlugin from "@swup/progress-plugin";
import Swup, { Location, updateHistoryRecord, type PageData, type Visit } from "swup";

import { backToTopBehavior } from "./floating-tools";
import { restoreHomePhotos } from "./home-photos";
import { clearNavigationMotion, showNavigationMotion } from "./navigation-motion";
import { mountPage, restorePageFocus, unmountPage } from "./page-lifecycle";
import { markReadingMenu } from "./reading-menu";
import {
  canStartReading,
  loadOfficialComments,
  officialCommentTarget,
  prepareReadingPage,
  type ReadingCounter,
} from "./reading-response";

const main = "#main-content";
const list = "[data-reading-list]";
const gallery = "[data-photo-gallery]";
const moments = '[data-reading-list="moments"]';
const message = "[data-message-page][data-reading-message]";
const messageComments = "#message-comments";
const listLink = `${list} a[data-reading-link]`;
const taxonomyLink = ".post-page :is(.post-categories, .post-tags) a[data-reading-link]";
const periodLink = `${list} a[data-reading-period]`;
const entryLink = `:is(${listLink}, ${taxonomyLink}, ${periodLink})`;
const pageLink = `${list} .pagination .page-window a[href]`;
const menuLink = "[data-site-header] a[data-reading-navigation]";
const extraLink = "a[data-reading-entry][href]";
const pageJump = `${list} [data-page-jump] button`;
const resultLink = `${pageLink}, ${pageJump}, ${periodLink}`;
const links = `${entryLink}, ${pageLink}, .post-page .post-navigation > a[data-reading-link], ${menuLink}, ${extraLink}`;

class ReadingHeadPlugin extends SwupHeadPlugin {
  override mount() {
    const selector = "link[rel=stylesheet][href]";
    const loading = new WeakMap<HTMLLinkElement, Promise<unknown>>();
    const responses = new WeakMap<Visit, PageData>();
    this.on("page:load", (visit, { page }) => {
      if (page) responses.set(visit, page);
    });
    // Swup queues Back once content:replace starts. Wait for styles while the visit
    // can still be aborted, then commit its body, scroll and page:view together.
    this.before("animation:skip", async (visit) => {
      const page = responses.get(visit)!;
      // Relative head assets must resolve against the final URL after a redirect.
      if (page.url !== visit.to.url) {
        updateHistoryRecord(page.url);
        const target = (this.swup.location = Location.fromUrl(page.url));
        visit.to.url = target.url;
        visit.to.hash = target.hash;
      }
      const required = new Set(
        [...visit.to.document!.head.querySelectorAll<HTMLLinkElement>(selector)].map(
          (link) => link.href,
        ),
      );
      const update = Promise.resolve(this.updateHead(visit, { page }));
      const waits = new Set([update]);
      for (const link of document.head.querySelectorAll<HTMLLinkElement>(selector)) {
        if (link.sheet || !required.has(link.href)) continue;
        // Head waits for newly inserted sheets. Forward can reuse one whose first
        // visit was interrupted and whose original request is still in flight.
        const pending = loading.get(link) ?? update;
        loading.set(link, pending);
        waits.add(pending);
      }
      await Promise.all(waits);
    });
  }
}

function isLocalGalleryHistory(pathname: string) {
  const route = document.querySelector<HTMLElement>(`${gallery}:not([data-photo-leaving])`)?.dataset
    .photoRoute;
  return Boolean(route && new URL(route, document.baseURI).pathname === pathname);
}

// Halo's automatic tracker wraps pushState with the subject of the initial document.
// For a soft visit, use the rendered subject with the same public counter endpoint.
function countVisit(counter: ReadingCounter, visit: Visit) {
  try {
    if (localStorage.getItem("haloTracker.disabled")) return;
  } catch {
    return;
  }
  void fetch("/apis/api.halo.run/v1alpha1/trackers/counter", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      group: "content.halo.run",
      ...counter,
      hostname: location.hostname,
      screen: `${screen.width}x${screen.height}`,
      language: navigator.language,
      url: visit.to.url,
      referrer: new URL(visit.from.url, location.origin).href,
    }),
  }).catch(() => {});
}

interface ReadingPosition {
  top: number;
  returnFocus?: string;
  expandedTags?: boolean;
  cover?: { src: string; ratio: number };
  homeEntry?: { width: number; offset: number; projectLeft?: number };
  messageLayout?: { width: number; wall: number; comments: number; atComments: boolean };
}

function messageLayout() {
  const page = document.querySelector(message);
  if (!page) return;
  const bounds = page.querySelector(messageComments)?.getBoundingClientRect();
  const readingLine = innerHeight / 2;
  return {
    width: innerWidth,
    wall: page.querySelector("[data-message-wall]")?.getBoundingClientRect().height ?? 0,
    comments: page.querySelector(".comment-body")?.getBoundingClientRect().height ?? 0,
    atComments: Boolean(bounds && bounds.top <= readingLine && bounds.bottom > readingLine),
  };
}

function messageHistoryTarget(position: ReadingPosition | undefined, hash?: string) {
  if (hash && hash !== messageComments) return null;
  const page = document.querySelector<HTMLElement>(message);
  if (!page) return null;
  const progress = history.state?.mochiMessageProgress;
  const savedCommentAnchor =
    progress?.scope === `${location.pathname}:${page.dataset.subjectName}` &&
    progress?.anchor?.id === messageComments;
  const atComments =
    position?.messageLayout?.atComments ?? (savedCommentAnchor || hash === messageComments);
  return atComments ? page.querySelector<HTMLElement>(messageComments) : null;
}

function visibleReturnTarget(position?: ReadingPosition) {
  if (!position?.returnFocus) return;
  // Only one of the responsive page windows is displayed at a time.
  return [...document.querySelectorAll<HTMLElement>(position.returnFocus)].find(
    (element) => element.getClientRects().length > 0,
  );
}

function returnTarget(position?: ReadingPosition) {
  const target = visibleReturnTarget(position);
  if (position?.returnFocus?.startsWith("#site-navigation ")) {
    const link = document.querySelector(position.returnFocus);
    if (link) {
      const group = [...document.querySelectorAll("#site-navigation details:not([open])")].find(
        (details) => details.contains(link),
      );
      const summary = group?.querySelector<HTMLElement>(":scope > summary");
      if (summary?.getClientRects().length) return summary;
      if (!target || group) return document.querySelector<HTMLElement>("[data-open-menu]");
    }
  }
  if (target || !position?.returnFocus?.startsWith("button[data-writing-period=")) return target;
  // The home calendar is populated asynchronously, including after a native Back.
  const card = document.querySelector<HTMLElement>("[data-writing-card]");
  if (!card) return;
  card.tabIndex = -1;
  const restoreCell = () => {
    if (document.activeElement === card) restorePageFocus(visibleReturnTarget(position));
  };
  card.addEventListener(
    "focus",
    () => {
      if (card.dataset.state === "complete") restoreCell();
      else card.addEventListener("mochi:writing-ready", restoreCell, { once: true });
    },
    { once: true },
  );
  return card;
}

function linkReturnFocus(link: Element) {
  if (link.closest("#mc-center")) return "#mc-open";
  if (link.matches(pageJump)) return pageJump;
  if (!(link instanceof HTMLAnchorElement)) return;
  const href = `[href="${CSS.escape(link.getAttribute("href")!)}"]`;
  if (link.matches(".neighbor")) {
    // WebKit can restore the fragment URL without reapplying :target to the new DOM.
    let id: string;
    try {
      id = decodeURIComponent(location.hash.slice(1));
    } catch {
      return;
    }
    if (!id || !document.getElementById(id)?.hasAttribute("data-prose-footnote")) return;
    const nav = link.closest(".top-navigation")
      ? ".top-navigation .post-navigation"
      : "#article-content + .post-navigation";
    return `${nav} > a.neighbor${href}`;
  }
  if (link.dataset.writingPeriod) {
    return `button[data-writing-period="${CSS.escape(link.dataset.writingPeriod)}"]`;
  }
  if (link.matches(extraLink)) {
    const card = link.closest<HTMLElement>("[data-reading-card]");
    const scope = card ? `[data-reading-card="${CSS.escape(card.dataset.readingCard!)}"] ` : "";
    // A decorative cover and its title open the same page. Return focus to its readable title.
    const entry =
      link.dataset.readingEntry === "project-preview"
        ? "project-title"
        : link.dataset.readingEntry!;
    return `${scope}a[data-reading-entry="${CSS.escape(entry)}"]${href}`;
  }
  if (link.matches(menuLink)) {
    return link.matches(".brand")
      ? ".brand[data-reading-navigation]"
      : `#site-navigation a[data-reading-navigation]${href}`;
  }
  // Responsive numbers, next and quick-skip links can share the same href.
  if (link.matches(pageLink))
    return `${pageLink}[aria-label="${CSS.escape(link.getAttribute("aria-label")!)}"]`;
  return link.matches(entryLink) ? `${entryLink}${href}` : undefined;
}

function restorePosition(position: ReadingPosition) {
  if (position.expandedTags)
    document
      .querySelector<HTMLButtonElement>('[data-tag-toggle]:not([aria-expanded="true"])')
      ?.click();
  // The writing grid above recent posts may have finished loading on only one
  // side of a native Back. Restore the link's viewport offset at the same width.
  const anchor = position.homeEntry;
  const entry = anchor?.width === innerWidth ? visibleReturnTarget(position) : undefined;
  const project = entry?.closest<HTMLElement>(".home-project-card");
  if (project && anchor?.projectLeft !== undefined)
    project.parentElement!.scrollTo({ left: anchor.projectLeft, behavior: "instant" });
  const top =
    entry && anchor
      ? scrollY + (project ?? entry).getBoundingClientRect().top - anchor.offset
      : position.top;
  window.scrollTo({ top, behavior: "instant" });
}

// Text drafts belong to the widget. If it cannot store them, keep a real document
// boundary so its native beforeunload protection can still protect the editor.
function canNavigateComments(page: Document, officialArticle: boolean) {
  if (officialArticle && !window.navigation?.currentEntry) return false;
  if (
    !officialArticle &&
    !(
      page.querySelector('[data-reading-list="moments"] template[data-comment-template]') &&
      page.head.querySelector('link[rel="modulepreload"][href^="/plugins/PluginCommentWidget/"]')
    )
  )
    return true;
  try {
    const key = "mochi.comment-storage-check";
    localStorage.setItem(key, "1");
    localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function initReadingNavigation(onVisitStart: () => void, onResultsReplace: () => void) {
  if (!canStartReading(document, "haloTracker" in window)) return;
  // A direct visit runs Halo's own bootstrap. Soft visits initialize only after commit.
  let officialTarget = officialCommentTarget(document);
  if (!canNavigateComments(document, !!officialTarget)) return;
  markReadingMenu(document.querySelector("#site-navigation"), document.baseURI);
  const themeAssets = new URL(/* @vite-ignore */ ".", import.meta.url).href;
  const commentNextStyles = `${location.origin}/plugins/PluginCommentNext/assets/static/comment-next.css`;
  const commentMounts = new WeakMap<Visit, () => void>();
  const swup = new Swup({
    containers: [main],
    linkSelector: links,
    cache: false,
    ignoreVisit: (_url, { el, event }) =>
      Boolean(event?.defaultPrevented || el?.closest("[data-no-swup]")),
    // Native fragment entries have no source. Swup already ignores same-path changes
    // and cancels an in-flight visit when Back takes the reader to another path.
    skipPopStateHandling: (event): boolean =>
      isLocalGalleryHistory(location.pathname) ||
      Boolean(event.state?.source && event.state.source !== "swup"),
    animationSelector: false,
    plugins: [
      new SwupProgressPlugin({ delay: 300 }),
      new ReadingHeadPlugin({
        // Keep the previous page visible while a new page's layout is loading.
        awaitAssets: true,
        // Lazy theme modules and Comment Next install styles once per document.
        persistTags: (el) =>
          el instanceof HTMLLinkElement &&
          el.rel === "stylesheet" &&
          (el.href.startsWith(themeAssets) || el.href.split(/[?#]/, 1)[0] === commentNextStyles),
      }),
      new SwupAccessibilityPlugin({
        announcements: { visit: "{title}", url: "{url}" },
      }),
    ],
  });

  const root = document.documentElement;
  const mobileHeader = matchMedia("(width < 768px)");
  let headerHandoff: Visit | undefined;
  swup.hooks.before("history:popstate", (visit) => {
    if (!mobileHeader.matches) return;
    // Native history may scroll the outgoing DOM before the destination is ready.
    root.dataset.headerHandoff ??= root.dataset.scrolled ?? String(scrollY > 0);
    headerHandoff = visit;
  });
  const finishHeaderHandoff = (visit?: Visit) => {
    if (!headerHandoff || (visit && visit !== headerHandoff)) return;
    root.dataset.scrolled = String(scrollY > 0);
    delete root.dataset.headerHandoff;
    headerHandoff = undefined;
  };
  swup.hooks.on("content:scroll", finishHeaderHandoff);
  swup.hooks.on("visit:abort", finishHeaderHandoff);
  swup.hooks.on("visit:fail", finishHeaderHandoff);
  window.addEventListener("pagehide", () => finishHeaderHandoff());

  let nativeHandoff = false;
  function replaceNativeEntry(visit: Visit) {
    nativeHandoff = true;
    const navigation = window.navigation;
    const editor =
      officialTarget ??
      document
        .querySelector(`${moments} .comment-body comment-widget`)
        ?.closest<HTMLElement>(".comment-body");
    const destinationKey = navigation?.currentEntry?.key;
    if (
      editor?.childElementCount &&
      navigation &&
      typeof currentEntry === "string" &&
      destinationKey !== currentEntry
    ) {
      // The target URL already owns this entry. Native navigation can still be
      // cancelled by the widget. Keep Swup listening and restore the live editor.
      const sourceKey = currentEntry;
      const handoff = navigation.navigate(visit.to.url + visit.to.hash, { history: "replace" });
      void handoff.committed?.catch(() => {
        if (swup.visit !== visit || navigation.currentEntry?.key !== destinationKey) return;
        nativeHandoff = false;
        const off = swup.hooks.replace(
          "history:popstate",
          (back, args, handle) => {
            if (navigation.currentEntry?.key !== sourceKey) {
              handle?.(back, args);
              return;
            }
            swup.location = Location.fromUrl(location.href);
            departing = false;
            nativeDeparture = undefined;
            editor.inert = false;
            finishHeaderHandoff();
          },
          { once: true },
        );
        void navigation.traverseTo(sourceKey).finished?.catch(off);
      });
      return true;
    }
    // Only a newly pushed entry needs Swup's Back + assign handoff. On traversal
    // the browser is already at the intended entry; another Back would skip it.
    if (
      visit.history.popstate ||
      visit.history.action === "replace" ||
      visit.from.url === visit.to.url
    ) {
      location.replace(visit.to.url + visit.to.hash);
      return true;
    }
    return false;
  }
  swup.hooks.replace("visit:fail", async (visit, args, fallback) => {
    if (!replaceNativeEntry(visit)) await fallback?.(visit, args);
  });
  const entryKey = (): string | number | undefined =>
    window.navigation?.currentEntry?.key || history.state?.index;
  let currentEntry = entryKey();
  let departing = false;
  let readingTop: number | undefined;
  document.addEventListener("mochi:photo-route", () => {
    // A successful local group visit already rendered its results and updated history.
    swup.location = Location.fromUrl(location.href);
    currentEntry = entryKey();
    departing = false;
  });
  // On touch screens a reader must leave the paragraph to reach an adjacent-post link.
  // Keep the last settled body viewport for that return trip.
  function rememberReadingPosition() {
    const bounds = document.querySelector("#article-content")?.getBoundingClientRect();
    const middle = innerHeight / 2;
    if (bounds && bounds.top <= middle && bounds.bottom >= middle) readingTop = scrollY;
  }
  document.addEventListener("scrollend", rememberReadingPosition);
  rememberReadingPosition();
  const positions = new Map<string | number, ReadingPosition>();
  let nativeDeparture: { to: string; position: ReadingPosition } | undefined;
  let officialDeparture: ReadingPosition | undefined;
  function capturePosition(link?: Element): ReadingPosition {
    const returnFocus = link
      ? linkReturnFocus(link)
      : currentEntry !== undefined
        ? positions.get(currentEntry)?.returnFocus
        : undefined;
    const image = document.querySelector<HTMLImageElement>(".post-cover");
    const cover =
      image?.naturalWidth && image.naturalHeight
        ? { src: image.src, ratio: image.naturalWidth / image.naturalHeight }
        : undefined;
    const entry = link ?? document.activeElement;
    const project = entry?.closest<HTMLElement>(".home-project-card");
    const homeAnchor =
      project ??
      entry?.closest(
        ".home-writing-entry, .home-moment-entry, .home-recent-moments .home-section-more",
      );
    const homeEntry =
      homeAnchor && returnFocus
        ? {
            width: innerWidth,
            offset: homeAnchor.getBoundingClientRect().top,
            projectLeft: project?.parentElement?.scrollLeft,
          }
        : undefined;
    return {
      top: link?.matches(".neighbor") && !returnFocus ? (readingTop ?? scrollY) : scrollY,
      returnFocus,
      cover,
      expandedTags: document.querySelector('[data-tag-toggle][aria-expanded="true"]') !== null,
      homeEntry,
      messageLayout: messageLayout(),
    };
  }
  window.navigation?.addEventListener("navigate", (event) => {
    if (officialTarget?.childElementCount && !event.destination.sameDocument) {
      const link = event.sourceElement?.closest("a") ?? document.activeElement?.closest("a");
      officialDeparture = capturePosition(link ?? undefined);
      if (link?.matches(".neighbor")) officialDeparture.returnFocus ??= "#article-content";
    }
    if (event.navigationType === "traverse") nativeDeparture = undefined;
    if (
      nativeHandoff ||
      event.defaultPrevented ||
      event.navigationType !== "traverse" ||
      !event.destination.sameDocument ||
      // A pending request can push a URL before replacing the current entry's DOM.
      // Back to that still-mounted entry can already use native restoration.
      event.destination.key === currentEntry
    )
      return;
    const destination = Location.fromUrl(event.destination.url);
    // Same-page fragments and gallery groups restore themselves. For a Swup
    // traversal, suppress the browser's scroll before it can move the old DOM.
    if (destination.url === swup.location.url || isLocalGalleryHistory(destination.pathname))
      return;
    if (event.hasUAVisualTransition) {
      // WebKit can scroll the old document before popstate. Save before it moves, while
      // keeping native restoration available to finish the swipe snapshot handoff.
      if (!departing) nativeDeparture = { to: event.destination.key, position: capturePosition() };
      return;
    }
    if (!event.canIntercept || !positions.has(event.destination.key)) return;
    // Cancel the outgoing Comment Next editor's scroll before the DOM swap.
    if (document.querySelector(`${message} .comment-body:focus-within`))
      window.scrollTo({ left: scrollX, top: scrollY, behavior: "instant" });
    event.intercept({ scroll: "manual", focusReset: "manual" });
  });
  // WebKit can recreate a pushed URL without its History API state. Its navigation
  // entry key survives that recreation and distinguishes repeat visits to the same URL.
  const storageKey = "mochi.reading-positions";
  function storedPosition(): ReadingPosition | undefined {
    const key = window.navigation?.currentEntry?.key;
    try {
      if (key) {
        const position = JSON.parse(sessionStorage.getItem(storageKey) ?? "{}")[key];
        if (position) return position;
      }
    } catch {
      // Storage may be disabled.
    }
    return history.state?.mochiReading;
  }
  function persistPosition(position: ReadingPosition) {
    const navigation = window.navigation;
    try {
      if (navigation?.currentEntry?.key) {
        const previous = JSON.parse(sessionStorage.getItem(storageKey) ?? "{}");
        const current: Record<string, ReadingPosition> = {};
        for (const { key } of navigation.entries()) {
          if (previous[key]) current[key] = previous[key];
        }
        current[navigation.currentEntry.key] = position;
        sessionStorage.setItem(storageKey, JSON.stringify(current));
        return;
      }
    } catch {
      // Fall back to the browser history entry when session storage is unavailable.
    }
    try {
      history.replaceState({ ...history.state, mochiReading: position }, "");
    } catch {
      // The in-document map still handles Back if history writes are restricted.
    }
  }
  // On a native Back, WebKit can expose the destination state to the outgoing document.
  // Save the live viewport only while the history record still belongs to this page.
  window.addEventListener("pagehide", () => {
    if (
      !departing &&
      entryKey() === currentEntry &&
      history.state?.url === location.pathname + location.search + location.hash
    )
      persistPosition(officialDeparture ?? { top: scrollY });
  });
  // Swup detaches its popstate listener during its native handoff. If the browser
  // freezes that document, reopen its current entry with a fresh navigation instance.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted && nativeHandoff) location.reload();
  });
  const navigationType = (
    performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined
  )?.type;
  if (navigationType === "back_forward" || navigationType === "reload") {
    const saved = storedPosition();
    if (saved) {
      // The native homepage has already reserved its layout and restored the viewport.
      // This module can arrive after the visitor has started scrolling.
      const home = document.querySelector("[data-reading-home]");
      if (!home) restorePosition(saved);
      if (!home || document.activeElement === document.body) {
        const target = returnTarget(saved);
        if (target?.id === "article-content") target.tabIndex = -1;
        restorePageFocus(target);
      }
    }
  }
  swup.hooks.on("visit:start", (visit) => {
    // The lazy editor can first enter the viewport while the next response is
    // pending. Don't accept new input into a page the reader just agreed to leave.
    if (officialTarget) officialTarget.inert = true;
    // The browser has already changed history.state on Back, but the old DOM is still live.
    const link = visit.trigger.el;
    clearNavigationMotion();
    document.querySelector(gallery)?.setAttribute("data-photo-leaving", "");
    onVisitStart();
    // A slow visit can push a URL while this DOM is still on screen. A second
    // traversal must keep the snapshot taken when the reader left that entry.
    if (!departing) {
      if (!visit.history.popstate) currentEntry = entryKey();
      const position =
        visit.history.popstate && nativeDeparture && nativeDeparture.to === entryKey()
          ? nativeDeparture.position
          : capturePosition(link);
      if (currentEntry !== undefined) positions.set(currentEntry, position);
      if (!visit.history.popstate) persistPosition(position);
      departing = true;
    }
    nativeDeparture = undefined;
    visit.animation.wait = true;
    visit.animation.animate = false;
    visit.a11y.focus = main;
  });
  const resumeComments = (visit: Visit) => {
    if (officialTarget && visit === swup.visit) officialTarget.inert = false;
  };
  swup.hooks.on("visit:abort", resumeComments);
  swup.hooks.on("visit:fail", resumeComments);
  swup.hooks.on("link:anchor", clearNavigationMotion);
  swup.hooks.before("scroll:top", (visit, { options }) => {
    if (
      visit.from.url === visit.to.url &&
      !visit.to.hash &&
      visit.trigger.el?.matches("#site-navigation a[data-reading-navigation]")
    )
      options.behavior = backToTopBehavior();
  });

  function destinationPosition() {
    const key = entryKey();
    return (key !== undefined ? positions.get(key) : undefined) ?? storedPosition();
  }

  swup.hooks.replace("visit:transition", async (visit, args, transition) => {
    const incoming = visit.to.document!;
    let page = prepareReadingPage(incoming);
    if (page && !canNavigateComments(incoming, !!page.comments)) page = null;
    if (page) {
      try {
        // Register plugin interactions before mounting and positioning the incoming content.
        if (incoming.querySelector(gallery)) await import("./photos");
        if (incoming.querySelector(moments)) await import("./moments");
        if (incoming.querySelector(".links-page[data-reading-links]")) await import("./links");
        if (incoming.querySelector(message)) await import("./message");
        if (incoming.querySelector("[data-friend-feed]")) await import("./friend-feed");
        if (page.comments) commentMounts.set(visit, await loadOfficialComments(page.comments));
      } catch {
        page = null;
      }
    }
    if (visit.done) return;
    if (!page) {
      if (replaceNativeEntry(visit)) return;
      // Swup has already pushed the target URL. Its native handoff unwinds that
      // entry before assigning the URL, preserving the document behind Back.
      visit.ignore();
      throw new Error("This page requires a native document navigation");
    }
    const position = visit.history.popstate ? destinationPosition() : undefined;
    const layout = position?.messageLayout;
    const wall = incoming.querySelector<HTMLElement>(`${message} [data-message-wall]`);
    if (layout && layout.width === innerWidth && wall) {
      wall.style.minHeight = `${layout.wall}px`;
      const comments = incoming.querySelector<HTMLElement>(`${message} .comment-body`);
      if (comments && layout.comments > 0) comments.style.minHeight = `${layout.comments}px`;
    }
    const cover = position?.cover;
    const image = incoming.querySelector<HTMLImageElement>(".post-cover");
    if (image && cover && image.src === cover.src) image.style.aspectRatio = `auto ${cover.ratio}`;
    const collection = document.querySelector(list)?.getAttribute("data-reading-list");
    if (
      collection &&
      collection === incoming.querySelector(list)?.getAttribute("data-reading-list") &&
      (visit.history.popstate || visit.trigger.el?.matches(resultLink))
    ) {
      visit.containers = [list];
    }
    visit.meta.counter = page.counter;
    await transition?.(visit, args);
  });

  swup.hooks.before("content:replace", (visit) => {
    document
      .querySelector("[data-reading-return-focus]")
      ?.removeAttribute("data-reading-return-focus");
    root.classList.remove("count-up-entry");
    if (visit.containers.includes(list)) return;
    unmountPage();
    root.style.removeProperty("--restored-cover-ratio");
    root.style.removeProperty("--restored-comment-body-height");
    const quick = document.querySelector<HTMLElement>("[data-quick-actions]");
    const next = visit.to.document?.querySelector<HTMLElement>("[data-quick-actions]");
    if (quick && next) {
      quick.dataset.currentPost = next.dataset.currentPost ?? "";
      quick.dataset.permalink = next.dataset.permalink ?? "";
    }
  });

  swup.hooks.on("content:replace", (visit) => {
    currentEntry = entryKey();
    departing = false;
    readingTop = undefined;
    if (visit.containers.includes(list)) {
      const summary = "[data-reading-result-summary]";
      const previous = document.querySelector(summary);
      const next = visit.to.document?.querySelector(summary);
      if (previous && next) previous.textContent = next.textContent;
      onResultsReplace();
      document
        .querySelector(list)
        ?.dispatchEvent(new Event("mochi:results-replaced", { bubbles: true }));
      return;
    }
    const photos = document.querySelector<HTMLElement>("[data-home-photos]");
    if (photos) restoreHomePhotos(photos, visit.history.popstate);
    mountPage();
    const mountComments = commentMounts.get(visit);
    officialDeparture = undefined;
    officialTarget = mountComments ? officialCommentTarget(document) : undefined;
    if (mountComments) {
      commentMounts.delete(visit);
      mountComments();
    }
  });
  swup.hooks.replace("content:scroll", (visit) => {
    const saved = visit.history.popstate ? destinationPosition() : undefined;
    const commentTarget = visit.history.popstate
      ? messageHistoryTarget(saved, visit.to.hash)
      : undefined;
    if (commentTarget) {
      commentTarget.scrollIntoView({ behavior: "instant", block: "start" });
      // Keep this landmark in view as the wall loads, with the same rules as the compose link.
      commentTarget.dispatchEvent(new window.Event("mochi:reading-anchor"));
      commentTarget.setAttribute("data-reading-return-focus", "");
      visit.a11y.focus = messageComments;
      return true;
    }
    if (
      !visit.history.popstate &&
      visit.to.hash === "#mochi-resume" &&
      document.querySelector("#mc-open, #mc-resources")
    ) {
      // The reading trail restores the saved paragraph after fonts and layout have settled.
      visit.a11y.focus = false;
      return true;
    }
    if (visit.to.hash && (!visit.history.popstate || !history.state?.source)) {
      const fragment = swup.getAnchorElement(visit.to.hash);
      if (fragment instanceof HTMLElement) {
        const footnote = fragment.hasAttribute("data-prose-footnote");
        // Back restores the control the reader used to leave the article. Only
        // directly following a footnote reference should highlight the note.
        if (!footnote || !saved) {
          fragment.scrollIntoView({ behavior: "instant" });
          if (!footnote) {
            fragment.setAttribute("data-reading-return-focus", "");
            visit.a11y.focus = "[data-reading-return-focus]";
          }
          return true;
        }
      }
    }
    if (!visit.history.popstate && visit.containers.includes(list)) {
      const target = document.querySelector(list);
      if (target) {
        target.scrollIntoView({ block: "start", behavior: "instant" });
        visit.a11y.focus = document.querySelector(listLink) ? listLink : list;
        visit.a11y.announce =
          target.querySelector("[aria-current='page']")?.getAttribute("aria-label") ?? undefined;
        return true;
      }
    }
    if (saved) restorePosition(saved);
    // A native history entry may have no theme snapshot. Keep its browser-restored viewport.
    else if (!visit.history.popstate) window.scrollTo({ top: 0, behavior: "instant" });
    const target = returnTarget(saved) ?? (saved && document.querySelector("#article-content"));
    if (target) {
      target.setAttribute("data-reading-return-focus", "");
      visit.a11y.focus = "[data-reading-return-focus]";
    }
    return true;
  });
  swup.hooks.on("page:view", (visit) => {
    if (!visit.history.popstate && !visit.to.hash) {
      showNavigationMotion(document.querySelector(visit.containers[0]));
    }
    if (visit.meta.counter) countVisit(visit.meta.counter as ReadingCounter, visit);
  });
  return (url: string, el?: Element) => swup.navigate(url, {}, { el });
}
