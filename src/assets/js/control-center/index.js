import { activity, initNoteLanding, initCommentLanding } from "./activity.js";
import { icon } from "./icons.js";
import { t } from "./labels.js";
import {
  q,
  qa,
  escape as esc,
  state,
  storageOK,
  storageKey,
  update,
  mark,
  posts,
  archivePath,
} from "./library.js";
import { initReading, postId, restore, selectedSize, setSize } from "./reading.js";

import "../../css/components/control-center.css";
import {
  filterNames,
  labels,
  feedMarkup,
  trailMarkup,
  collectionMarkup,
  manageMarkup,
  appearanceMarkup,
} from "./views.js";

if (
  window.top === window &&
  q(".nav-actions [data-scheme-toggle]") &&
  q("#mc-resources") &&
  !q("#mc-open")
)
  mount();
function mount() {
  const root = document.documentElement;
  const nav = q(".nav-actions");
  const schemeToggle = q("[data-scheme-toggle]", nav);

  function usesSheet() {
    const viewport = window.visualViewport;
    const height = viewport?.scale === 1 ? viewport.height : innerHeight;
    return innerWidth < 1024 && (innerWidth < 640 || height <= 500);
  }
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.id = "mc-open";
  trigger.className = "icon-button mc-trigger";
  trigger.title = t("title");
  trigger.setAttribute("aria-label", t("title"));
  trigger.setAttribute("aria-haspopup", "dialog");
  trigger.setAttribute("aria-controls", "mc-center");
  trigger.setAttribute("aria-expanded", "false");
  trigger.innerHTML = icon("grid-2-line");
  schemeToggle.after(trigger);
  root.classList.add("mc-ready");

  const panel = document.createElement("dialog");
  panel.id = "mc-center";
  panel.setAttribute("aria-labelledby", "mc-title");
  panel.innerHTML = `<div class="mc-shell">
      <button type="button" class="mc-grip" aria-label="${t("expand")}" aria-expanded="false"><i></i></button>
      <header class="mc-heading"><span class="mc-mark" aria-hidden="true">${icon("grid-2-line")}</span>
        <button class="mc-icon mc-back" aria-label="${t("back")}" hidden>${icon("left-line")}</button>
        <h2 tabindex="-1" id="mc-title">${t("title")}</h2><button class="mc-account" hidden></button>
        <button class="mc-icon mc-close" aria-label="${t("close")}">${icon("close-line")}</button></header>
      <div class="mc-tabs"><div role="tablist" aria-label="${t("tabs")}">
        <button id="mc-news-tab" role="tab" data-tab="news" aria-controls="mc-body">${t("news")}</button>
        <button id="mc-trail-tab" role="tab" data-tab="trail" aria-controls="mc-body">${t("trail")}</button></div>
        <a class="mc-utility" href="${esc(archivePath)}">${t("archives")} ${icon("right-small-line")}</a>
        <button class="mc-utility" data-section="manage">${t("manage")} ${icon("right-line")}</button></div>
      <div class="mc-filters" role="group" aria-label="${t("filters")}">${Object.entries(
        filterNames,
      )
        .map(
          ([key, label]) =>
            `<button data-filter="${key}" aria-controls="mc-body" aria-pressed="false">${label}</button>`,
        )
        .join("")}</div>
      <section id="mc-body" tabindex="0" role="tabpanel" aria-labelledby="mc-news-tab"></section>
      <p class="mc-footnote" hidden></p>
      <footer class="mc-footer"><button type="button" data-mode></button>
        <button type="button" data-section="appearance">${icon("settings-3-line")}${t("appearance")}</button></footer></div>`;
  document.body.append(panel);
  const body = q("#mc-body", panel);
  const title = q("#mc-title", panel);
  const backButton = q(".mc-back", panel);
  const tabs = q(".mc-tabs", panel);
  const filters = q(".mc-filters", panel);
  const footnote = q(".mc-footnote", panel);
  const grip = q(".mc-grip", panel);
  const account = q(".mc-account", panel);
  const login = q(":scope > [data-auth-entry]", nav);
  const userMenu = q(".account-menu", nav);
  const showAccount = login || userMenu;
  account.innerHTML = icon("user-1-line") + (login ? t("login") : t("account"));
  account.setAttribute("aria-haspopup", login ? "dialog" : "true");

  let tab = "news",
    section = "",
    filter = "all",
    pending = "";
  let result = null,
    articleResult = null,
    version = 0,
    positions = {};
  let rootTall = false,
    hoverOnly = false,
    hoverTimer,
    placing = false;
  const scrollKey = () => (tab === "news" ? "news/" + filter : "trail");
  function remember() {
    if (!section) positions[scrollKey()] = body.scrollTop;
  }
  function align() {
    const header = q(".nav-container").getBoundingClientRect();
    panel.style.setProperty("--mc-top", Math.max(6, header.bottom + 8) + "px");
    panel.style.setProperty(
      "--mc-right",
      Math.max(12, innerWidth - nav.getBoundingClientRect().right) + "px",
    );
  }
  function syncAppearance() {
    const accent = root.dataset.accentChoice || "default";

    for (const [key, value] of [
      ["size", selectedSize()],
      ["scheme", root.dataset.schemeChoice || "default"],
      ["accent", accent],
    ]) {
      qa(`[data-${key}]`, body).forEach((b) =>
        b.setAttribute("aria-pressed", String(b.dataset[key] === value)),
      );
    }
  }
  function syncMode() {
    const dark = root.dataset.colorScheme === "dark";
    q("[data-mode]", panel).innerHTML =
      icon(dark ? "sun-line" : "moon-line") + (dark ? t("toLight") : t("toDark"));
  }
  function setNote(value) {
    footnote.hidden = !value;
    footnote.textContent = value;
  }
  function draw() {
    const ticket = ++version;
    title.textContent = labels[section] || t("title");
    panel.dataset.view = section || tab;
    panel.dataset.filter = filter;
    q(".mc-mark", panel).hidden = !!section;
    backButton.hidden = !section;
    account.hidden = !!section || !showAccount;
    tabs.hidden = !!section;
    filters.hidden = !!section || tab !== "news";
    q(".mc-footer", panel).hidden = !!section;
    q("a.mc-utility", tabs).hidden = tab !== "news";
    q("[data-section=manage]", tabs).hidden = tab !== "trail";
    for (const b of qa("[role=tab]", tabs)) {
      b.setAttribute("aria-selected", String(b.dataset.tab === tab));
      b.tabIndex = b.dataset.tab === tab ? 0 : -1;
    }
    qa("[data-filter]", filters).forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset.filter === filter)),
    );
    if (section) {
      body.setAttribute("role", "region");
      body.setAttribute("aria-labelledby", "mc-title");
    } else {
      body.setAttribute("role", "tabpanel");
      body.setAttribute("aria-labelledby", `mc-${tab}-tab`);
    }
    body.removeAttribute("aria-busy");
    body.scrollTop = 0;
    body.tabIndex = section || tab === "trail" ? -1 : 0;
    setNote("");
    syncMode();
    if (section === "appearance") {
      body.innerHTML = appearanceMarkup();
      syncAppearance();
      return;
    }
    if (section === "account") {
      const links = qa("a", userMenu).filter((a) => !a.hidden);
      body.innerHTML = links
        .map(
          (a, i) => `<a class="mc-setting-line" href="${esc(a.href)}" data-account-link="${i}">
          <span>${esc(a.textContent.trim())}</span>${icon("right-line")}</a>`,
        )
        .join("");
      return;
    }
    if (section === "manage") {
      body.innerHTML = manageMarkup(pending);
      return;
    }
    if (section === "history" || section === "saved" || tab === "trail") {
      body.innerHTML = section ? collectionMarkup(section) : trailMarkup();
      if (!section) setNote(storageOK() ? t("local") : t("temporary"));
      body.scrollTop = !section ? positions.trail || 0 : 0;
      return;
    }
    if (!result) {
      body.setAttribute("aria-busy", "true");
      body.innerHTML = `<p class="mc-loading">${t("loading")}</p>`;
    }
    const paint = (data) => {
      body.innerHTML = feedMarkup(data, filter);
      body.scrollTop = positions[scrollKey()] || 0;
      body.removeAttribute("aria-busy");
    };
    if (result) {
      paint(result);
      return;
    }
    if (filter === "post") {
      if (articleResult) {
        paint(articleResult);
        return;
      }
      posts()
        .then((entries) => ({ entries, unavailable: [] }))
        .catch(() => ({ entries: [], unavailable: ["post"] }))
        .then((data) => {
          if (ticket !== version || !panel.open) return;
          articleResult = data;
          paint(data);
        });
      return;
    }
    activity().then((data) => {
      if (ticket !== version || !panel.open) return;
      result = data;
      paint(data);
    });
  }
  function setTall(on) {
    panel.toggleAttribute("data-tall", on);
    grip.setAttribute("aria-expanded", String(on));
    grip.setAttribute("aria-label", on ? t("collapse") : t("expand"));
  }
  function placePanel() {
    const sheet = usesSheet();
    panel.dataset.presentation = sheet ? "sheet" : "card";
    if (sheet) panel.showModal();
    else panel.show();
    root.classList.toggle("mc-center-open", sheet);
  }
  function open(byHover = false) {
    if (panel.open) return;
    if (q("dialog:modal")) return;
    mark("mc:before-open");
    const menu = q("[data-open-menu]", nav);
    if (menu?.getAttribute("aria-expanded") === "true") menu.click();
    qa(".site-header details[open]").forEach((d) => {
      d.open = false;
    });
    hoverOnly = byHover;
    tab = "news";
    section = "";
    pending = "";
    result = null;
    articleResult = null;
    positions = {};
    filter = "all";
    setTall(false);
    align();
    draw();
    const previous = document.activeElement;
    placing = true;
    placePanel();
    trigger.setAttribute("aria-expanded", "true");
    if (!byHover) q("[role=tab][aria-selected=true]", tabs)?.focus({ preventScroll: true });
    else if (previous === document.body) document.activeElement?.blur();
    else previous?.focus({ preventScroll: true });
    placing = false;
  }
  function closePanel(returnFocus = true) {
    clearTimeout(hoverTimer);
    hoverOnly = false;
    if (!panel.open) return;
    panel.close();
    root.classList.remove("mc-center-open");
    trigger.setAttribute("aria-expanded", "false");
    if (returnFocus) trigger.focus({ preventScroll: true });
  }
  function go(name) {
    remember();
    rootTall = panel.hasAttribute("data-tall");
    if (usesSheet()) setTall(false);
    section = name;
    pending = "";
    draw();
    title.focus({ preventScroll: true });
  }
  function back() {
    const left = section;
    if (usesSheet()) setTall(rootTall);
    section = "";
    pending = "";
    draw();
    const source = left === "account" ? account : q(`[data-section="${left}"]`, panel);
    source?.focus({ preventScroll: true });
  }
  function switchTab(key) {
    if (tab === key) return;
    remember();
    tab = key;
    draw();
  }
  function authenticate(original) {
    closePanel(false);
    original.click();
    const dialog = q(".login-dialog[open]");
    dialog?.addEventListener("close", () => trigger.focus({ preventScroll: true }), { once: true });
  }

  function pin() {
    hoverOnly = false;
    clearTimeout(hoverTimer);
  }
  trigger.addEventListener("click", () => {
    if (panel.open && !hoverOnly) {
      closePanel();
      return;
    }
    if (hoverOnly) {
      pin();
      q("[role=tab][aria-selected=true]", tabs)?.focus({ preventScroll: true });
    } else {
      pin();
      open();
    }
  });
  trigger.addEventListener("pointerenter", (e) => {
    clearTimeout(hoverTimer);
    if (
      e.pointerType === "mouse" &&
      matchMedia("(any-hover: hover)").matches &&
      !usesSheet() &&
      !panel.open
    )
      hoverTimer = setTimeout(() => open(true), 170);
  });
  function leave() {
    clearTimeout(hoverTimer);
    if (hoverOnly) hoverTimer = setTimeout(() => closePanel(false), 240);
  }
  trigger.addEventListener("pointerleave", leave);
  panel.addEventListener("pointerenter", () => clearTimeout(hoverTimer));
  panel.addEventListener("pointerleave", leave);
  panel.addEventListener("pointerdown", pin);
  panel.addEventListener("keydown", pin);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && hoverOnly) {
      clearTimeout(hoverTimer);
      closePanel(false);
    }
  });
  q(".mc-close", panel).onclick = () => closePanel();
  backButton.onclick = back;
  account.onclick = () => (login ? authenticate(login) : go("account"));
  panel.addEventListener("cancel", (e) => {
    e.preventDefault();
    closePanel();
  });
  panel.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closePanel();
      return;
    }
    if (
      !e.target.matches("[role=tab]") ||
      !["Home", "End", "ArrowRight", "ArrowLeft"].includes(e.key)
    )
      return;
    e.preventDefault();
    switchTab(
      e.key === "Home" ? "news" : e.key === "End" ? "trail" : tab === "news" ? "trail" : "news",
    );
    q("[role=tab][aria-selected=true]", tabs).focus();
  });
  panel.addEventListener("click", (e) => {
    if (e.target === panel) {
      closePanel();
      return;
    }
    const link = e.target.closest("a");
    if (link) {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      if (link.hasAttribute("data-account-link")) {
        const original = qa("a", userMenu).find((a) => a.href === link.href);
        if (original?.hasAttribute("data-auth-entry")) {
          e.preventDefault();
          authenticate(original);
          return;
        }
      }
      if (link.dataset.continue && link.dataset.continue === postId) {
        e.preventDefault();
        const row = state().visits.find((v) => v.id === postId);
        closePanel(false);
        restore(row);
        return;
      }
      closePanel(false);
      return;
    }
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.tab) switchTab(b.dataset.tab);
    else if (b.dataset.section) go(b.dataset.section);
    else if (b.dataset.filter && b.dataset.filter !== filter) {
      remember();
      filter = b.dataset.filter;
      draw();
    } else if (b.hasAttribute("data-retry")) {
      result = null;
      articleResult = null;
      draw();
    } else if (b.hasAttribute("data-mode") || b.dataset.scheme) {
      const choice = b.dataset.scheme || (root.dataset.colorScheme === "dark" ? "light" : "dark");
      mark("mochi:scheme-select", { choice, button: b, event: e });
      if (section === "appearance") syncAppearance();
    } else if (b.dataset.accent) {
      mark("mochi:accent-change", b.dataset.accent);
      syncAppearance();
    } else if (b.dataset.size) {
      setSize(b.dataset.size, b);
      syncAppearance();
    } else if (b.dataset.remove) {
      const key = section === "saved" ? "saved" : "visits";
      const index = qa("[data-remove]", body).indexOf(b);
      update((s) => {
        s[key] = s[key].filter((row) => row.id !== b.dataset.remove);
      });
      mark("mc:library");
      if (key === "visits" && b.dataset.remove === postId) mark("mc:reset-reading");
      const scroll = body.scrollTop;
      draw();
      body.scrollTop = scroll;
      const actions = qa("[data-remove]", body);
      (actions[index] || actions.at(-1) || backButton).focus({ preventScroll: true });
    } else if (b.dataset.confirm) {
      pending = b.dataset.confirm;
      body.innerHTML = manageMarkup(pending);
      q("[data-cancel]", body).focus();
    } else if (b.hasAttribute("data-cancel")) {
      const old = pending;
      pending = "";
      body.innerHTML = manageMarkup("");
      q(`[data-confirm="${old}"]`, body)?.focus();
    } else if (b.dataset.clear) {
      const key = b.dataset.clear;
      update((s) => {
        s[key] = [];
      });
      mark("mc:library");
      if (key === "visits") mark("mc:reset-reading");
      pending = "";
      draw();
      q("[data-paused]", body).focus();
    }
  });
  body.addEventListener("change", (e) => {
    if (e.target.matches("[data-paused]")) {
      update((s) => {
        s.paused = e.target.checked;
      });
      mark("mc:reset-reading");
    }
  });
  let drag = null,
    consumed = false;
  function stopDrag() {
    drag = null;
    panel.removeAttribute("data-dragging");
    panel.style.removeProperty("--mc-drag-height");
  }
  grip.addEventListener("pointerdown", (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    consumed = false;
    drag = { y: e.clientY, height: q(".mc-shell", panel).getBoundingClientRect().height };
    grip.setPointerCapture(e.pointerId);
  });
  grip.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const distance = drag.y - e.clientY;
    if (Math.abs(distance) < 5 && !consumed) return;
    consumed = true;
    const height = Math.max(150, Math.min(innerHeight * 0.88, drag.height + distance));
    panel.style.setProperty("--mc-drag-height", height + "px");
    panel.setAttribute("data-dragging", "");
  });
  grip.addEventListener("pointerup", (e) => {
    if (!drag) return;
    const distance = e.clientY - drag.y;
    stopDrag();
    if (Math.abs(distance) <= 28) return;
    consumed = true;
    if (distance > 0 && !panel.hasAttribute("data-tall")) closePanel();
    else setTall(distance < 0);
  });
  grip.addEventListener("pointercancel", () => {
    consumed = true;
    stopDrag();
  });
  grip.addEventListener("lostpointercapture", stopDrag);
  grip.onclick = () => {
    if (!consumed) setTall(!panel.hasAttribute("data-tall"));
    consumed = false;
  };
  document.addEventListener("pointerdown", (e) => {
    if (panel.open && !usesSheet() && !panel.contains(e.target) && !trigger.contains(e.target))
      closePanel(false);
  });
  document.addEventListener("focusin", (e) => {
    if (!placing && panel.open && !usesSheet() && !panel.contains(e.target) && e.target !== trigger)
      closePanel(false);
  });
  new MutationObserver(() => {
    syncMode();
    if (panel.open && section === "appearance") syncAppearance();
  }).observe(root, {
    attributes: true,
    attributeFilter: ["data-color-scheme", "data-accent-choice", "data-scheme-choice"],
  });
  function resize() {
    if (!panel.open) return;
    align();
    if (usesSheet() === panel.matches(":modal")) return;
    const focus = document.activeElement,
      scroll = body.scrollTop;
    placing = true;
    pin();
    stopDrag();
    setTall(false);
    rootTall = false;
    panel.close();
    placePanel();
    body.scrollTop = scroll;
    if (panel.contains(focus) && focus.getClientRects().length)
      focus.focus({ preventScroll: true });
    else title.focus({ preventScroll: true });
    placing = false;
  }
  addEventListener("resize", resize);
  window.visualViewport?.addEventListener("resize", resize);
  addEventListener("storage", (e) => {
    if (!panel.open) return;
    if (section === "appearance") syncAppearance();
    else if (tab === "trail" && (e.key === null || e.key === storageKey)) draw();
  });
  addEventListener("pagehide", () => closePanel(false));
  void initReading();
  initNoteLanding();
  initCommentLanding();
}
