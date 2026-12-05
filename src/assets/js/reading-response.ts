export function hasLightGallery(page: Document) {
  return !!page.head.querySelector('script[src^="/plugins/PluginLightGallery/"]');
}

const untrackedPages =
  "[data-reading-list], [data-reading-gallery], .links-page[data-reading-links]";

// Text Diagram 1.5.2 prepends its bootstrap even to ordinary paragraphs.
function requiresDocumentLoad(page: Document) {
  // LightGallery 1.x binds matching pages on DOMContentLoaded from the head.
  if (hasLightGallery(page)) return true;
  if (page.querySelector('[data-reading-list="moments"] .moment-text :is(script, text-diagram)'))
    return true;
  const prose = page.querySelector("#article-content");
  if (!prose) return false;
  if (prose.querySelector("text-diagram")) return true;
  const diagramLoader = 'script[src="/plugins/text-diagram/assets/static/mermaid.min.js"]';
  return [...prose.querySelectorAll("script")].some(
    (script) =>
      !script.matches(diagramLoader) &&
      !(
        script.previousElementSibling?.matches(diagramLoader) &&
        script.textContent.includes("mermaid.run(")
      ),
  );
}

export interface ReadingCounter {
  name: string;
  plural: "posts" | "singlepages";
}

const widgetModule = "/plugins/PluginCommentWidget/assets/static/comment-widget.js";
export function officialCommentTarget(page: Document) {
  const script = page.querySelector(
    ":is(.post-page[data-reader-post], .single-page[data-reading-page]) #comments .comment-body > div[id] + script[type=module][data-pjax]:not([src])",
  );
  return script?.previousElementSibling as HTMLDivElement | undefined;
}

interface OfficialComments {
  module: string;
  id: string;
  kind: "Post" | "SinglePage";
  name: string;
}

// Match the resource container and module preload produced by Halo's selected widget.
// Other script-based comment providers keep their own document initialization.
function officialComments(
  page: Document,
  kind: OfficialComments["kind"],
  name?: string,
): OfficialComments | undefined {
  const target = officialCommentTarget(page);
  const bootstrap = target?.nextElementSibling?.textContent;
  const asset = page.head
    .querySelector(`link[rel="modulepreload"][href^="${widgetModule}?"]`)
    ?.getAttribute("href");
  if (
    !name ||
    !target ||
    !asset ||
    !bootstrap?.includes(JSON.stringify(asset)) ||
    !bootstrap.includes(JSON.stringify("#" + target.id))
  )
    return;
  return { module: asset, id: target.id, kind, name };
}

export async function loadOfficialComments({ module, id, kind, name }: OfficialComments) {
  const { init } = await import(/* @vite-ignore */ new URL(module, location.origin).href);
  if (typeof init !== "function") throw new Error("Missing Comment Widget init");
  return () =>
    init("#comments .comment-body > #" + CSS.escape(id), {
      group: "content.halo.run",
      kind,
      name,
    });
}

// Only a standard tracker for the rendered resource can join the reading session.
function readingPage(page: Document): {
  tracker?: HTMLScriptElement & { mochiInitialView?: boolean };
  comments?: OfficialComments;
} | null {
  const article = page.querySelector<HTMLElement>(".post-page[data-reader-post]");
  const singlePage = page.querySelector<HTMLElement>(".single-page[data-reading-page]");
  const resourceName = article?.dataset.readerPost ?? singlePage?.dataset.readingPage;
  const home = page.querySelector<HTMLElement>("[data-reading-home]");
  const message = page.querySelector<HTMLElement>("[data-reading-message][data-message-page]");
  if (
    (!resourceName && !home && !message && !page.querySelector(untrackedPages)) ||
    requiresDocumentLoad(page)
  )
    return null;
  const scripts = page.querySelectorAll(".comment-body script");
  const comments =
    scripts.length === 1
      ? officialComments(page, article ? "Post" : "SinglePage", resourceName)
      : undefined;
  if (scripts.length && !comments) return null;
  const trackers = [...page.head.querySelectorAll<HTMLScriptElement>("script[src]")].filter(
    (script) => /(?:^|\/)halo-tracker\.js(?:[?#]|$)/.test(script.getAttribute("src") ?? ""),
  );
  if (!trackers.length) return { comments };
  const [tracker] = trackers;
  const { group, plural, name } = tracker.dataset;
  if (
    trackers.length !== 1 ||
    tracker.getAttribute("src") !== "/halo-tracker.js" ||
    group !== "content.halo.run" ||
    plural !== (article ? "posts" : "singlepages") ||
    !name ||
    name !== (resourceName ?? home?.dataset.readingHome ?? message?.dataset.readingMessage) ||
    Object.keys(tracker.dataset).some((key) => !["group", "plural", "name"].includes(key))
  )
    return null;
  return { tracker, comments };
}

export function canStartReading(page: Document, hasNativeTracker: boolean) {
  const initial = readingPage(page);
  if (!initial) return false;
  if (initial.tracker) return initial.tracker.mochiInitialView === true;
  // Halo can omit the tracker on article previews. Only collection and plugin pages may start without one.
  return !hasNativeTracker && page.querySelector(untrackedPages) !== null;
}

export function prepareReadingPage(
  page: Document,
): { counter?: ReadingCounter; comments?: OfficialComments } | null {
  const target = readingPage(page);
  if (!target) return null;
  const pageData = target.comments ? { comments: target.comments } : {};
  if (!target.tracker) return pageData;
  target.tracker.remove();
  const { name, plural } = target.tracker.dataset;
  return { ...pageData, counter: { name: name!, plural: plural as ReadingCounter["plural"] } };
}
