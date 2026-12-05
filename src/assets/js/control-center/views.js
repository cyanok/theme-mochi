import { selectRows, dayKey } from "./activity.js";
import { icon } from "./icons.js";
import { t } from "./labels.js";
import { escape as esc, state, storageOK, dateText, archivePath } from "./library.js";
import { palettes } from "./preferences.js";
import { postId, sizes, canResume, progressText } from "./reading.js";
const kinds = {
  post: [t("post"), "book-2-line"],
  moment: [t("moment"), "quill-pen-line"],
  comment: [t("comment"), "chat-1-line"],
  message: [t("message"), "mail-open-line"],
};
const filterNames = {
  all: t("all"),
  post: t("post"),
  moment: t("moment"),
  comment: t("comment"),
  message: t("message"),
};
const labels = {
  history: t("history"),
  saved: t("saved"),
  manage: t("manage"),
  appearance: t("appearance"),
  account: t("account"),
};
const timeFmt = new Intl.DateTimeFormat(document.documentElement.lang || undefined, {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const weekdayFmt = new Intl.DateTimeFormat(document.documentElement.lang || undefined, {
  weekday: "short",
});

function feedMarkup(result, filter) {
  const rows = selectRows(result.entries, filter, postId);
  if (!rows.length) {
    const failed =
      result.unavailable?.includes(filter) ||
      (filter === "all" && !result.entries.length && result.unavailable?.length);
    const title = failed
      ? t("unavailable")
      : filter === "all"
        ? t("emptyFeed")
        : t("emptyType", filterNames[filter]);
    return `<div class="mc-empty"><strong>${title}</strong>${failed ? `<button type="button" class="mc-retry" data-retry>${t("retry")}</button>` : ""}<a data-reading-entry="center-archives" href="${esc(archivePath)}">${t("browse")} ${icon("arrow-right-line")}</a></div>`;
  }
  const groups = new Map();
  for (const row of rows) {
    const key = dayKey(row.date);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return [...groups.values()]
    .map((group) => {
      const d = new Date(group[0].date);
      const day = dateText(d);
      return `<section class="mc-day" aria-label="${day}"><h3><span>${day}</span><small>${weekdayFmt.format(d)}</small></h3>
        <ol>${group.map(eventRow).join("")}</ol></section>`;
    })
    .join("");
}
function eventRow(row) {
  const [type, glyph] = kinds[row.kind];
  const sourceLabel = { post: t("post"), moment: t("moment"), page: t("page") }[row.source];
  const subject =
    row.kind === "comment"
      ? `<span class="mc-subject">${icon("corner-down-right-line")}<span>${esc(sourceLabel)} · ${esc(row.subject)}</span></span>`
      : "";
  const countLabel = row.count > 1 ? t("threadCount", row.count) : "";
  const grouping = countLabel
    ? `<span class="mc-count" title="${countLabel}">${t("commentsCount", row.count)}</span>`
    : "";
  const dest =
    row.kind === "comment"
      ? t("commentDestination", sourceLabel + " · " + row.subject)
      : row.kind === "message"
        ? t("noteDestination")
        : "";
  return `<li data-kind="${row.kind}">
      <a class="mc-event" ${row.kind === "post" ? 'data-reading-entry="center-post"' : ""} href="${esc(row.path)}" aria-label="${esc([type, row.context, countLabel, row.title].filter(Boolean).join(" · ") + " " + dest)}">
        <span class="mc-rail" aria-hidden="true"><i>${icon(glyph)}</i></span>
        <span class="mc-event-copy">
          <span class="mc-meta"><b>${type}</b>${row.context ? `<span class="mc-context">${esc(row.context)}</span>` : ""}${grouping}
          <time datetime="${esc(row.date)}" title="${esc(new Date(row.date).toLocaleString(document.documentElement.lang || undefined))}">${timeFmt.format(new Date(row.date))}</time></span>
          <span class="mc-event-title" title="${esc(row.title)}">${esc(row.title)}</span>${subject}
        </span>
      </a></li>`;
}
function resumeHref(row) {
  return row.path + "#mochi-resume";
}
function trailDate(when) {
  const date = new Date(when),
    today = new Date(),
    yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (dayKey(date) === dayKey(today)) return t("today");
  if (dayKey(date) === dayKey(yesterday)) return t("yesterday");
  return dateText(when);
}
function stored(info, reading, removable) {
  const resume = canResume(reading);
  const detail = reading
    ? [progressText(reading), resume && reading.heading].filter(Boolean).join(" · ")
    : "";
  return `<div class="mc-stored">
      <a data-reading-entry="trail" ${resume ? `data-continue="${esc(info.id)}"` : ""} href="${esc(resume ? resumeHref(info) : info.path)}">
        <span class="mc-stored-line"><strong title="${esc(info.title)}">${esc(info.title)}</strong>
          ${removable ? "" : `<time datetime="${new Date(info.when).toISOString()}">${trailDate(info.when)}</time>`}</span>
        ${detail ? `<small title="${esc(detail)}">${esc(detail)}</small>` : ""}
      </a>${removable ? `<button class="mc-icon mc-remove" data-remove="${esc(info.id)}" aria-label="${esc(t("removeEntry", info.title))}">${icon("delete-2-line")}</button>` : ""}
      </div>`;
}
function trailMarkup() {
  const s = state(),
    resume = s.visits.find(canResume);
  const byId = new Map(s.visits.map((row) => [row.id, row]));
  const percent = resume ? Math.min(99, Math.round(resume.ratio * 100)) : 0;
  const reading = resume
    ? `<a class="mc-resume" data-reading-entry="trail" data-continue="${esc(resume.id)}" href="${esc(resumeHref(resume))}">
      <span class="mc-resume-copy"><span class="mc-resume-meta">${icon("book-open-text-line")}${t("resume")}</span>
        <span class="mc-resume-title">${esc(resume.title)}</span>
        <span class="mc-resume-caption" title="${esc(resume.heading || "")}">${esc(resume.heading ? t("readTo", resume.heading) : t("lastPosition"))}</span></span>
      <span class="mc-progress-ring" style="--mc-progress:${percent}%" aria-label="${t("percentRead", percent)}">${percent}<small>%</small></span></a>`
    : "";
  function group(key, list, hint) {
    const preview = key === "history" && resume ? list.filter((row) => row.id !== resume.id) : list;
    return `<section class="mc-trail-group">
        <button class="mc-group-link" data-section="${key}"><strong>${icon(key === "history" ? "history-line" : "bookmark-line")}${labels[key]}</strong><span>${t("postCount", list.length)} ${icon("right-small-line")}</span></button>
        ${preview
          .slice(0, 2)
          .map((row) => stored(row, byId.get(row.id), false))
          .join("")}
        ${list.length ? "" : `<p class="mc-inline-empty">${hint}</p>`}
        </section>`;
  }
  return (
    reading +
    group("history", s.visits, s.paused ? t("pausedHint") : t("historyHint")) +
    group("saved", s.saved, t("savedHint")) +
    `<p class="mc-footnote">${esc(t(storageOK() ? "local" : "temporary"))}</p>`
  );
}
function collectionMarkup(section) {
  const saved = section === "saved";
  const s = state(),
    rows = saved ? s.saved : s.visits;
  if (rows.length) {
    const byId = new Map(s.visits.map((row) => [row.id, row]));
    const groups = new Map();
    for (const row of rows) {
      const date = trailDate(row.when);
      if (!groups.has(date)) groups.set(date, []);
      groups.get(date).push(row);
    }
    return [...groups]
      .map(
        ([date, entries]) => `<section class="mc-trail-date"><h3>${date}</h3>
        ${entries.map((row) => stored(row, byId.get(row.id), true)).join("")}</section>`,
      )
      .join("");
  }
  return `<div class="mc-empty"><span class="mc-empty-icon">${icon(saved ? "bookmark-line" : "history-line")}</span>
      <div><strong>${saved ? t("noSaved") : t("noHistory")}</strong><p>${saved ? t("savedEmptyHint") : s.paused ? t("pausedHint") : t("historyEmptyHint")}</p></div></div>`;
}
function manageMarkup(pending) {
  const s = state();
  const toggler = `<label class="mc-setting-line"><span>${t("pause")}</span><input type="checkbox" role="switch" data-paused ${s.paused ? "checked" : ""}><i class="mc-switch" aria-hidden="true"></i></label>`;
  return (
    toggler +
    [
      ["visits", t("visits")],
      ["saved", t("bookmark")],
    ]
      .map(([key, name]) => {
        if (pending === key)
          return `<div class="mc-confirm"><strong>${t("confirmClear", name, s[key].length)}</strong><div>
        <button data-cancel>${t("cancel")}</button><button data-clear="${key}">${t("confirm")}</button></div></div>`;
        return `<button class="mc-setting-line" data-confirm="${key}" ${s[key].length ? "" : "disabled"}>
        <span>${t("clear", name)}</span><small>${t("postCount", s[key].length)}</small>${icon("right-line")}</button>`;
      })
      .join("")
  );
}
function options(name, items, aria) {
  return `<div class="mc-segment" role="group" aria-label="${aria}">${items
    .map(([key, label]) => `<button data-${name}="${key}" type="button">${label}</button>`)
    .join("")}</div>`;
}
function appearanceMarkup(soundEnabled) {
  const sound = soundEnabled
    ? `<label class="mc-setting-line"><span>${t("sound")}</span><input type="checkbox" role="switch" data-ui-sound><i class="mc-switch" aria-hidden="true"></i></label>`
    : "";
  return `<div class="mc-pref"><h3>${t("size")}</h3>
      ${options("size", Object.entries(sizes), t("size"))}</div>
      <div class="mc-pref"><h3>${t("scheme")}</h3>${options(
        "scheme",
        [
          ["default", t("followSite")],
          ["light", t("light")],
          ["dark", t("dark")],
        ],
        t("scheme"),
      )}</div>
      <div class="mc-pref"><h3>${t("palette")}</h3><div class="mc-swatches" role="group" aria-label="${t("palette")}">${palettes
        .map(
          ([key, name, color]) =>
            `<button data-accent="${key}" type="button"><i aria-hidden="true" style="--swatch:${color}"></i><span>${name}</span></button>`,
        )
        .join("")}</div></div>${sound}`;
}
export {
  filterNames,
  labels,
  feedMarkup,
  trailMarkup,
  collectionMarkup,
  manageMarkup,
  appearanceMarkup,
};
