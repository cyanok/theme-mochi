import { browseProgress } from "./browse-progress";
import { createMessageRenderer } from "./message-content";
import { initMessageImages } from "./message-images";
import { MessageFeed, messagePaper, type MessagePage, type MessageRecord } from "./message-state";
import { onPageMount } from "./page-lifecycle";
import { initMasonry } from "./paged-list";

onPageMount((signal) => {
  const root = document.querySelector<HTMLElement>("[data-message-page]");
  if (root) initMessages(root, signal);
});

function initMessages(root: HTMLElement, signal: AbortSignal) {
  const find = <T extends Element = HTMLElement>(name: string) =>
    root.querySelector<T>(`[data-message-${name}]`)!;
  const label = (name: string) => root.dataset[name] ?? "";
  const wall = find("wall");
  const status = find("status");
  const more = find<HTMLButtonElement>("more");
  const retry = find<HTMLButtonElement>("retry");
  const cancelRestore = find<HTMLButtonElement>("cancel-restore");
  const comments = find("comments");
  const component = comments.querySelector<HTMLElement>("comment-widget, comment-next");
  const cardTemplate = find<HTMLTemplateElement>("card-template");
  const subjectName = root.dataset.subjectName!;
  const endpoint = "/apis/api.commentnext.xhhao.com/v1alpha1/comments";
  const initials = new Intl.Segmenter(document.documentElement.lang || "zh-CN", {
    granularity: "grapheme",
  });
  const rendered = new WeakMap<HTMLElement, MessageRecord>();
  const renderContent = createMessageRenderer(window, label("imagePreviewLabel"));
  const wallFeed = new MessageFeed(async (page, signal) => {
    const url = new URL(endpoint, location.origin);
    url.search = new URLSearchParams({
      group: "content.halo.run",
      kind: "SinglePage",
      version: "v1alpha1",
      name: subjectName,
      page: String(page),
      size: "20",
      withReplies: "false",
      sort: "latest",
    }).toString();
    return readPage(url, signal);
  }, true);
  const replyTotals = new Map<string, number>();
  const countFeeds = new Map<string, MessageFeed>();
  let wallRequest = 0;
  let wallFeedback: ReturnType<typeof setTimeout> | undefined;
  let wallRetryRefresh = false;
  const progress = browseProgress(
    "mochiMessageProgress",
    `${location.pathname}:${subjectName}`,
    wall,
    "data-message-id",
    comments,
  );
  let restoreTarget = progress.target;
  let restoring = false;
  let restoreRevision = 0;

  const disposeMasonry = initMasonry(root);
  initMessageImages(root, signal);

  async function readPage(url: URL, signal: AbortSignal): Promise<MessagePage> {
    // Read as a visitor even when the browser is signed in as an administrator.
    const response = await fetch(url, {
      credentials: "omit",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal,
    });
    if (!response.ok) throw new Error("Comments unavailable");
    return response.json() as Promise<MessagePage>;
  }

  function author(item: MessageRecord) {
    return item.owner?.displayName || label("anonymous");
  }

  function fillRecord(node: HTMLElement, item: MessageRecord) {
    const query = <T extends Element = HTMLElement>(name: string) =>
      node.querySelector<T>(`[data-message-${name}]`);
    query("author")!.textContent = author(item);
    const image = query<HTMLImageElement>("avatar")!;
    const fallback = query("avatar-fallback")!;
    fallback.textContent =
      initials.segment(author(item))[Symbol.iterator]().next().value?.segment ?? "";
    let avatar = "";
    try {
      const url = new URL(item.owner?.avatar ?? "", location.origin);
      if (item.owner?.avatar && ["https:", "http:"].includes(url.protocol)) avatar = url.href;
    } catch {}
    if (avatar && image.getAttribute("src") !== avatar) {
      image.hidden = true;
      fallback.hidden = false;
      image.onload = () => {
        image.hidden = false;
        fallback.hidden = true;
      };
      image.onerror = () => {
        image.hidden = true;
        fallback.hidden = false;
      };
      image.src = avatar;
    } else if (!avatar) {
      image.hidden = true;
      fallback.hidden = false;
      image.removeAttribute("src");
    }
    const time = query<HTMLTimeElement>("date")!;
    const date = new Date(item.spec.creationTime ?? item.metadata.creationTimestamp ?? "");
    time.hidden = !Number.isFinite(date.getTime());
    if (!time.hidden) {
      time.dateTime = date.toISOString();
      time.textContent = new Intl.DateTimeFormat(document.documentElement.lang || "zh-CN", {
        dateStyle: "medium",
      }).format(date);
      time.title = date.toLocaleString(document.documentElement.lang || "zh-CN");
    }
    const content = query("content")!;
    if (rendered.get(node)?.spec.content !== item.spec.content || !content.firstElementChild) {
      content.replaceChildren(renderContent(item.spec.content ?? ""));
    }
    const count =
      replyTotals.get(item.metadata.name) ?? Math.max(0, item.status?.visibleReplyCount ?? 0);
    query("count")!.textContent = label("replyCount").replace("{0}", String(count));
    const pin = query("pinned");
    if (pin) pin.hidden = !(item.top ?? item.spec.top);
    const article = node.querySelector<HTMLElement>("article")!;
    article.dataset.paper = String(messagePaper(item.metadata.name));
    rendered.set(node, item);
  }

  function recordNode(item: MessageRecord) {
    const node = cardTemplate.content.firstElementChild!.cloneNode(true) as HTMLElement;
    node.dataset.messageId = item.metadata.name;
    return node;
  }

  function renderWall() {
    const existing = new Map(
      [...wall.children].map((node) => [
        (node as HTMLElement).dataset.messageId,
        node as HTMLElement,
      ]),
    );
    const names = new Set(wallFeed.items.map((item) => item.metadata.name));
    for (const [name, node] of existing) if (!name || !names.has(name)) node.remove();
    let position = wall.firstElementChild;
    for (const item of wallFeed.items) {
      const node = existing.get(item.metadata.name) ?? recordNode(item);
      fillRecord(node, item);
      // Leave unchanged cards connected so focus and native snippet selections survive append.
      if (node !== position) wall.insertBefore(node, position);
      position = node.nextElementSibling;
    }
    wall.dispatchEvent(new Event("page-appended"));
    more.hidden = !wallFeed.hasNext;
    more.disabled = wallFeed.loading;
  }

  function focusAdded(list: HTMLElement, previous: Set<string>, feedback: HTMLElement) {
    const added = [...list.querySelectorAll<HTMLElement>("[data-message-id]")].find(
      (node) => !previous.has((node as HTMLElement).dataset.messageId!),
    );
    const item = added ?? list.lastElementChild;
    const target =
      item?.querySelector<HTMLElement>("a[href], button:not(:disabled)") ??
      item?.querySelector<HTMLElement>("article") ??
      feedback;
    if (!(target instanceof HTMLButtonElement) && !(target instanceof HTMLAnchorElement))
      target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "nearest", behavior: "auto" });
  }

  function setWallStatus(text: string) {
    progress.keepFallbackPosition(() => {
      status.textContent = text;
    });
  }

  async function loadWall(refresh = false, manual = false) {
    if (root.dataset.pluginAvailable !== "true" || (wallFeed.loading && !refresh)) return false;
    const request = ++wallRequest;
    const previous = new Set(wallFeed.items.map((item) => item.metadata.name));
    clearTimeout(wallFeedback);
    setWallStatus("");
    wall.setAttribute("aria-busy", "true");
    retry.hidden = true;
    more.disabled = true;
    wallRetryRefresh = refresh;
    if (!wall.children.length) {
      wallFeedback = setTimeout(() => {
        setWallStatus(label("loading"));
      }, 250);
    }
    try {
      const completed = await (refresh ? wallFeed.refresh() : wallFeed.load());
      if (!completed) return false;
      progress.keepFallbackPosition(() => {
        renderWall();
        status.textContent = wallFeed.items.length ? "" : label("empty");
      });
      progress.save(Math.max(restoreTarget, wallFeed.nextPage - 1));
      if (manual) focusAdded(wall, previous, status);
      return true;
    } catch (error) {
      if (request !== wallRequest || (error instanceof DOMException && error.name === "AbortError"))
        return false;
      progress.keepFallbackPosition(() => {
        renderWall();
        status.textContent = label("error");
        retry.hidden = false;
      });
      return false;
    } finally {
      if (request === wallRequest) {
        clearTimeout(wallFeedback);
        more.disabled = wallFeed.loading;
        wall.setAttribute("aria-busy", String(wallFeed.loading));
      }
    }
  }

  async function restoreWall() {
    const revision = ++restoreRevision;
    restoring = true;
    cancelRestore.hidden = restoreTarget <= 1;
    do {
      if (!(await loadWall())) break;
      if (revision !== restoreRevision) return;
      if (!wallFeed.hasNext || wallFeed.nextPage > restoreTarget) {
        restoreTarget = Math.max(1, wallFeed.nextPage - 1);
        progress.keepFallbackPosition(() => wall.style.removeProperty("min-height"));
        void progress.finish(restoreTarget);
        break;
      }
      setWallStatus(label("restoring"));
    } while (revision === restoreRevision);
    if (revision === restoreRevision) {
      restoring = false;
      progress.keepFallbackPosition(() => {
        cancelRestore.hidden = true;
        wall.style.removeProperty("min-height");
      });
    }
  }
  function stopRestore() {
    restoreRevision++;
    restoring = false;
    wallRequest++;
    wallFeed.cancel();
    clearTimeout(wallFeedback);
    wall.style.removeProperty("min-height");
    restoreTarget = Math.max(1, wallFeed.nextPage - 1);
    progress.cancel(restoreTarget);
    cancelRestore.hidden = true;
    wall.setAttribute("aria-busy", "false");
    status.textContent = "";
    retry.hidden = true;
    renderWall();
  }

  function createReplyFeed(name: string, size: number) {
    return new MessageFeed((page, signal) => {
      const url = new URL(`${endpoint}/${encodeURIComponent(name)}/replies`, location.origin);
      url.search = new URLSearchParams({ page: String(page), size: String(size) }).toString();
      return readPage(url, signal);
    }, false);
  }

  function updateReplyTotal(name: string, feed: MessageFeed) {
    // Halo's persisted comment status can lag behind the reply-created event.
    // The anonymous reply endpoint counts only currently public replies, including after moderation.
    if (feed.total !== undefined) {
      replyTotals.set(name, feed.total);
      const node = [...wall.children].find(
        (entry) => (entry as HTMLElement).dataset.messageId === name,
      );
      const count = node?.querySelector<HTMLElement>("[data-message-count]");
      if (count) count.textContent = label("replyCount").replace("{0}", String(feed.total));
    }
  }

  async function refreshReplyCount(name: string) {
    countFeeds.get(name)?.cancel();
    const feed = createReplyFeed(name, 1);
    countFeeds.set(name, feed);
    try {
      if ((await feed.load()) && countFeeds.get(name) === feed) {
        updateReplyTotal(name, feed);
        countFeeds.delete(name);
      }
    } catch (error) {
      if (
        countFeeds.get(name) !== feed ||
        (error instanceof DOMException && error.name === "AbortError")
      )
        return;
      status.textContent = label("replyError");
      retry.hidden = false;
    }
  }

  function watchComponent() {
    if (!component || root.dataset.pluginAvailable !== "true") return;
    const body = component.closest<HTMLElement>(".comment-body");
    const reservedHeight = Number.parseFloat(body?.style.minHeight ?? "");
    if (body && reservedHeight > 0) {
      const release = () => {
        body.style.removeProperty("min-height");
        observer.disconnect();
        clearTimeout(reserveTimer);
        body.removeEventListener("click", release);
      };
      const observer = new ResizeObserver(() => {
        if (component.getBoundingClientRect().height >= reservedHeight - 1) release();
      });
      observer.observe(component);
      const reserveTimer = setTimeout(release, 12000);
      body.addEventListener("click", release, { once: true, signal });
      signal.addEventListener("abort", release, { once: true });
    }
    const componentStatus = find("component-status");
    const reload = find<HTMLButtonElement>("component-reload");
    // Registration only hands control to the plugin; its own requests and feedback stay native.
    comments.setAttribute("aria-busy", "true");
    const timer = setTimeout(() => {
      comments.removeAttribute("aria-busy");
      componentStatus.textContent = label("componentError");
      reload.hidden = false;
    }, 12000);
    signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
    void customElements.whenDefined(component.localName).then(() => {
      clearTimeout(timer);
      if (signal.aborted) return;
      comments.removeAttribute("aria-busy");
      componentStatus.textContent = "";
      reload.hidden = true;
    });
    reload.addEventListener("click", () => location.reload(), { signal });
  }

  cancelRestore.addEventListener("click", stopRestore, { signal });
  more.addEventListener(
    "click",
    () => {
      if (restoring) return;
      restoreTarget = 1;
      progress.cancel(Math.max(1, wallFeed.nextPage - 1));
      void loadWall(false, true);
    },
    { signal },
  );
  retry.addEventListener(
    "click",
    async () => {
      if (restoreTarget >= wallFeed.nextPage && !wallRetryRefresh && !countFeeds.size)
        await restoreWall();
      else await loadWall(wallRetryRefresh || countFeeds.size > 0, true);
      if (!signal.aborted) await Promise.all([...countFeeds.keys()].map(refreshReplyCount));
    },
    { signal },
  );
  // Native inline reply composers emit this window event without a subject/comment ID.
  // Reread public totals for the loaded wall only; never infer a count from a submitted result.
  window.addEventListener(
    "halo:comment-reply:created",
    () => {
      for (const item of wallFeed.items) void refreshReplyCount(item.metadata.name);
    },
    { signal },
  );
  window.addEventListener(
    "halo:comment:created",
    () => {
      if (restoring) stopRestore();
      void loadWall(true);
    },
    { signal },
  );
  function stopRequests() {
    restoreRevision++;
    restoring = false;
    wallRequest++;
    clearTimeout(wallFeedback);
    wallFeed.cancel();
    wall.setAttribute("aria-busy", "false");
    for (const feed of countFeeds.values()) feed.cancel();
  }
  window.addEventListener("pagehide", stopRequests, { signal });
  window.addEventListener(
    "pageshow",
    (event) => {
      if (event.persisted) {
        void loadWall(true).then(() => {
          if (!signal.aborted && restoreTarget >= wallFeed.nextPage && wallFeed.hasNext)
            void restoreWall();
        });
        for (const name of replyTotals.keys()) void refreshReplyCount(name);
      }
    },
    { signal },
  );
  signal.addEventListener(
    "abort",
    () => {
      stopRequests();
      countFeeds.clear();
      disposeMasonry?.();
      progress.dispose();
    },
    { once: true },
  );
  // Public wall data and sanitized light-DOM content do not depend on editor registration.
  if (root.dataset.pluginAvailable === "true") void restoreWall();
  watchComponent();
}
