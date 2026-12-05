import { visibleComment, subject, commentPath, siteDiscussionAvailable } from "./comment-source.js";
import { t } from "./labels.js";
import { q, qa, readPublic, isPublic, localPath, posts, archivePath } from "./library.js";

function fragment(html) {
  const node = document.createElement("template");
  node.innerHTML = html || "";
  return node.content;
}
function plain(html) {
  const content = fragment(html);
  qa("script,style,noscript,template", content).forEach((el) => el.remove());
  const text = (content.textContent || "").replace(/\s+/g, " ").trim();
  return text || (q("img", content) ? t("image") : "");
}

async function moments() {
  if (config.moments !== "true") return [];
  const doc = fragment(await readPublic("/moments", "html"));
  return qa(".moments-list > li[id]", doc).map((li) => {
    const text = q(".moment-text", li)?.textContent?.trim().replace(/\s+/g, " ") || t("media");
    return {
      id: li.id,
      kind: "moment",
      date: q("time[datetime]", li)?.dateTime,
      path: "/moments#" + encodeURIComponent(li.id),
      comments: Number(li.dataset.commentCount) || 0,
      context: q(".moment-owner", li)?.textContent.trim() || "",
      title: text,
    };
  });
}

const config = q("#mc-resources")?.dataset || {};
const commentNext = config.commentNext === "true";
async function thread(ref) {
  const { row } = ref;
  const params = new URLSearchParams({
    group: ref.group,
    kind: ref.kind,
    name: ref.id,
    version: "v1alpha1",
    page: "1",
    size: "8",
    sort: "spec.creationTime,desc",
  });
  const page = await readPublic("/apis/api.halo.run/v1alpha1/comments?" + params);
  return page.items
    .filter((item) => visibleComment(item, ref))
    .map((item) => {
      const id = item.metadata.name;
      const path = commentPath(row, id, commentNext);
      return {
        id,
        thread: [ref.group, ref.kind, ref.id].join("/"),
        kind: "comment",
        context: item.owner?.displayName || t("guest"),
        date: item.spec.creationTime || item.metadata.creationTimestamp,
        title: plain(item.spec.content),
        subject: row.title,
        source: row.kind,
        path,
      };
    })
    .filter((row) => row.title);
}
async function publicPages() {
  const page = await readPublic(
    "/apis/api.content.halo.run/v1alpha1/singlepages?page=1&size=50&sort=spec.publishTime,desc",
  );
  return page.items.filter(
    (item) =>
      isPublic(item) && item.spec.allowComment !== false && localPath(item.status.permalink),
  );
}
async function guestbook(pages) {
  if (!commentNext) return [];
  const walls = pages.filter((page) => page.spec.template === "page_message.html").slice(0, 3);
  const results = await Promise.all(walls.map(wallNotes));
  return results.flat();
}
async function wallNotes(wall) {
  const path = localPath(wall.status.permalink);
  const ref = { id: wall.metadata.name, group: "content.halo.run", kind: "SinglePage" };
  const params = new URLSearchParams({
    group: ref.group,
    kind: ref.kind,
    version: "v1alpha1",
    name: ref.id,
    page: "1",
    size: "20",
    withReplies: "false",
    sort: "latest",
  });
  const result = await readPublic("/apis/api.commentnext.xhhao.com/v1alpha1/comments?" + params);
  const items = new Map();
  for (const item of [...(result.pinnedItems || []), ...result.items]) {
    if (visibleComment(item, ref) && item.owner?.role !== "admin") {
      const id = item.metadata.name;
      items.set(id, {
        id,
        kind: "message",
        thread: wall.metadata.name,
        context: item.owner?.displayName || t("guest"),
        date: item.spec.creationTime || item.metadata.creationTimestamp,
        title: plain(item.spec.content),
        path: path + "#mc-note-" + encodeURIComponent(id),
      });
    }
  }
  return [...items.values()].filter((item) => item.title);
}
function onRepeatedLink(prefix, locate, signal) {
  document.addEventListener(
    "click",
    (event) => {
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const link = event.target.closest?.("a.mc-event");
      if (link?.href === location.href && location.hash.startsWith(prefix)) {
        event.preventDefault();
        locate();
      }
    },
    { signal },
  );
}
export function initCommentLanding(signal) {
  const discussion = q("#comments");
  if (!commentNext || !discussion) return;
  // First bring the public comment section into view to mount the lazy widget.
  // The plugin follows its own public comment link once the list has rendered.
  const locate = () => {
    const id = location.hash.slice(1);
    if (
      discussion &&
      id.startsWith("comment-next-comment-") &&
      !document.getElementById(id) &&
      !discussion.querySelector("comment-widget, comment-next")?.shadowRoot?.getElementById(id)
    ) {
      discussion.scrollIntoView({ block: "start", behavior: "instant" });
    }
  };
  locate();
  addEventListener("hashchange", locate, { signal });
  // A second visit to the current fragment doesn't fire a browser hashchange.
  // Let Comment Next handle the same permalink again, keeping the history intact.
  onRepeatedLink(
    "#comment-next-comment-",
    () =>
      dispatchEvent(
        new HashChangeEvent("hashchange", { oldURL: location.href, newURL: location.href }),
      ),
    signal,
  );
}
let cached,
  lastFetch = 0;
export function activity() {
  if (cached && Date.now() - lastFetch < 60000) return cached;
  lastFetch = Date.now();
  const articles = posts();
  const momentRows = moments();
  const canDiscuss = siteDiscussionAvailable(config, async () => {
    // An archive has no individual post/page restriction. Its widget flag also
    // covers third-party comment providers that do not identify as Comment Next.
    const archive = fragment(await readPublic(archivePath, "html"));
    return q("#mc-resources", archive)?.dataset.commentWidget === "true";
  });
  const pages = canDiscuss.then((enabled) => (enabled ? publicPages() : []));
  const pageSubjects = pages.then(async (items) => {
    const candidates = items
      .filter(
        (item) =>
          item.stats?.comment > 0 &&
          !["page_home.html", "page_message.html"].includes(item.spec.template),
      )
      .slice(0, 8);
    const verified = await Promise.allSettled(
      candidates.map(async (item) => {
        const path = localPath(item.status.permalink);
        // A site may supply its own template. Only link a discussion it actually renders.
        if (item.spec.template && !["page_about.html", "page.html"].includes(item.spec.template)) {
          const content = fragment(await readPublic(path, "html"));
          if (!q("#comments", content)) return null;
        }
        return {
          kind: "page",
          id: item.metadata.name,
          title: item.spec.title,
          path,
          comments: item.stats.comment,
        };
      }),
    );
    return verified.flatMap((entry) =>
      entry.status === "fulfilled" && entry.value ? [entry.value] : [],
    );
  });
  const discussions = Promise.all([
    canDiscuss,
    Promise.allSettled([articles, momentRows, pageSubjects]),
  ]).then(async ([enabled, sources]) => {
    if (!enabled) return [];
    const refs = sources.flatMap((result) =>
      result.status === "fulfilled"
        ? result.value
            .filter((row) => row.comments > 0)
            .slice(0, 8)
            .map(subject)
        : [],
    );
    const results = await Promise.allSettled(refs.map(thread));
    if (
      (results.length && results.every((result) => result.status === "rejected")) ||
      sources.every((result) => result.status === "rejected")
    )
      throw Error("Comments unavailable");
    return results.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
  });
  cached = Promise.allSettled([articles, momentRows, discussions, pages.then(guestbook)]).then(
    (results) => {
      const entries = results
        .flatMap((result) => (result.status === "fulfilled" ? result.value : []))
        .filter((item) => item.path && Number.isFinite(Date.parse(item.date)))
        .sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || a.id.localeCompare(b.id));
      if (results.some((result) => result.status === "rejected")) cached = null;
      const unavailable = ["post", "moment", "comment", "message"].filter(
        (kind, i) => results[i].status === "rejected",
      );
      return { entries, unavailable };
    },
  );
  return cached;
}
export function dayKey(date) {
  const d = new Date(date);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join("-");
}
export function selectRows(entries, filter, current) {
  const rows = entries.filter((row) => !(row.kind === "post" && row.id === current));
  if (filter !== "all") return rows.filter((row) => row.kind === filter).slice(0, 24);
  const displayed = [],
    byThread = new Map(),
    discussionsPerDay = new Map(),
    notesPerDay = new Map();
  for (const row of rows) {
    if (row.kind === "message") {
      const day = dayKey(row.date),
        n = notesPerDay.get(day) || 0;
      if (n < 2) {
        displayed.push(row);
        notesPerDay.set(day, n + 1);
      }
    } else if (row.kind === "comment") {
      const day = dayKey(row.date),
        key = [day, row.thread].join("/");
      const earlier = byThread.get(key);
      if (earlier) {
        earlier.count++;
        continue;
      }
      const n = discussionsPerDay.get(day) || 0;
      if (n >= 2) continue;
      discussionsPerDay.set(day, n + 1);
      const grouped = { ...row, count: 1 };
      displayed.push(grouped);
      byThread.set(key, grouped);
    } else displayed.push(row);
  }
  return displayed.slice(0, 22);
}

// A public wall note is a real rendered card. Only link to notes from its initial page.
export function initNoteLanding() {
  const wall = q("[data-message-wall]");
  if (!wall) return;
  let observer, waitTimer, cueTimer, current;
  function stopWaiting() {
    observer?.disconnect();
    clearTimeout(waitTimer);
  }
  function clearCue() {
    clearTimeout(cueTimer);
    current?.classList.remove("mc-note-target");
    current = null;
  }
  function locate() {
    stopWaiting();
    clearCue();
    if (!location.hash.startsWith("#mc-note-")) return;
    const id = location.hash.slice(9);
    const section = q(".message-wall-section");
    const find = () =>
      qa("[data-message-id]", wall).find(
        (item) => encodeURIComponent(item.dataset.messageId) === id,
      );
    function focusCard() {
      const node = find();
      if (!node) return false;
      stopWaiting();
      node.tabIndex = -1;
      node.dataset.mcLanding = "";
      node.focus({ preventScroll: true });
      node.scrollIntoView({ block: "center", behavior: "instant" });
      void node.offsetWidth;
      node.classList.add("mc-note-target");
      current = node;
      cueTimer = setTimeout(clearCue, 2800);
      return true;
    }
    if (!focusCard()) {
      section?.scrollIntoView({ block: "start", behavior: "instant" });
      observer = new MutationObserver(focusCard);
      observer.observe(wall, { childList: true, subtree: true });
      waitTimer = setTimeout(stopWaiting, 5000);
    }
  }
  locate();
  addEventListener("hashchange", locate);
  onRepeatedLink("#mc-note-", locate);
  addEventListener("pagehide", () => {
    stopWaiting();
    clearCue();
  });
}
