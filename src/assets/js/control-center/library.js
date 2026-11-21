export const q = (selector, scope = document) => scope.querySelector(selector);
export const qa = (selector, scope = document) => [...scope.querySelectorAll(selector)];
export const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c],
  );

export const storageKey = "mochi.reader.v1";
const blank = () => ({ visits: [], saved: [], paused: false, size: "default" });
let memory = blank();
let persistent = true;
let lastRaw;
const previewKey = "mochi.preview.reader.v1";

export function state() {
  if (persistent) {
    try {
      let raw = localStorage.getItem(storageKey);
      if (raw === null && lastRaw === undefined) {
        const preview = localStorage.getItem(previewKey);
        if (preview !== null) {
          localStorage.setItem(storageKey, preview);
          localStorage.removeItem(previewKey);
          raw = preview;
        }
      }
      if (raw === lastRaw) return memory;
      lastRaw = raw;
      const saved = JSON.parse(raw || "null");
      if (saved !== null && typeof saved === "object") {
        const rows = (items) =>
          Array.isArray(items)
            ? items
                .filter(
                  (row) =>
                    row &&
                    typeof row.id === "string" &&
                    typeof row.title === "string" &&
                    localPath(row.path) &&
                    Number.isFinite(new Date(row.when).getTime()),
                )
                .map((row) => ({ ...row, path: localPath(row.path) }))
            : [];
        memory = {
          visits: rows(saved.visits).slice(0, 30),
          saved: rows(saved.saved),
          paused: saved.paused === true,
          size: saved.size,
        };
      } else memory = blank();
    } catch {
      persistent = false;
    }
  }
  return memory;
}
export function update(change) {
  const next = state();
  change(next);
  try {
    const raw = JSON.stringify(next);
    localStorage.setItem(storageKey, raw);
    lastRaw = raw;
    persistent = true;
  } catch {
    persistent = false;
  }
  return persistent;
}
export const storageOK = () => persistent;
export function dateText(value) {
  const date = new Date(value);
  return new Intl.DateTimeFormat(document.documentElement.lang || undefined, {
    year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}

export function mark(name, value) {
  document.dispatchEvent(new CustomEvent(name, { detail: value }));
}

export function localPath(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value, location.href);
    if (
      url.origin !== location.origin ||
      !/^https?:$/.test(url.protocol) ||
      url.pathname.startsWith("//")
    )
      return null;
    return url.pathname + url.search;
  } catch {
    return null;
  }
}
export const archivePath = localPath(q("#mc-resources")?.dataset.archivesPath) || "/archives";
export const isPublic = (item) =>
  item?.spec?.visible === "PUBLIC" &&
  item.spec.publish === true &&
  !item.spec.deleted &&
  !item.metadata?.deletionTimestamp &&
  item.status?.phase === "PUBLISHED" &&
  !item.status.hideFromList;

export async function readPublic(path, type = "json") {
  const response = await fetch(path, {
    credentials: "omit",
    signal: AbortSignal.timeout(6000),
    headers: { Accept: type === "json" ? "application/json" : "text/html" },
  });
  if (!response.ok) throw Error("Public source unavailable");
  return type === "json" ? response.json() : response.text();
}
function asPost(item) {
  if (!isPublic(item)) return null;
  const path = localPath(item.status.permalink);
  return (
    path && {
      id: item.metadata.name,
      kind: "post",
      path,
      title: item.spec.title,
      date: item.spec.publishTime,
      context: item.categories?.[0]?.spec.displayName || "",
      comments: item.spec.allowComment !== false ? item.stats?.comment || 0 : 0,
    }
  );
}
const postAPI = "/apis/api.content.halo.run/v1alpha1/posts";
let catalog,
  catalogTime = 0;
export function posts() {
  if (!catalog || Date.now() - catalogTime > 60000) {
    catalogTime = Date.now();
    catalog = readPublic(
      postAPI + "?page=1&size=30&sort=spec.publishTime,desc&sort=metadata.name,desc",
    )
      .then((list) => list.items.map(asPost).filter(Boolean))
      .catch((error) => {
        catalog = null;
        throw error;
      });
  }
  return catalog;
}
