import "../css/main.css";
import { initAppearance } from "./appearance";
import { initCodeBlocks } from "./code-blocks";
import { initCommentInputSize } from "./comment-input-size";
import { initArticleImages } from "./content-images";
import { initFloatingTools } from "./floating-tools";
import { initLoginDialog } from "./login-dialog";
import { initNavigation } from "./navigation";
import { clearNavigationMotion } from "./navigation-motion";
import { initPageGeometry } from "./page-geometry";
import { onPageMount } from "./page-lifecycle";
import { initPagination } from "./pagination";
import { canAccessConsole } from "./permissions";
import { initImageGlow, initProse } from "./prose";
import { initQuickActions } from "./quick-actions";
import { initReading } from "./reading";
import { initSearchShortcut, openSearch, searchAvailable, searchOpen } from "./search";
import { runningDays } from "./site-days";
import { initSocialLinks } from "./social-links";
import { createSoundPlayer } from "./sound";
import { initTagCloud } from "./tag-cloud";
import { initToasts } from "./toast";

import authFormStyle from "../css/auth-form.css?url";

const geometry = initPageGeometry();
initToasts();
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const playSound = createSoundPlayer();
const appearance = initAppearance(playSound);
const navigation = initNavigation(playSound);
initLoginDialog(navigation.closeMenus, authFormStyle);
let reading: ReturnType<typeof initReading>;
const floatingTools = initFloatingTools(reducedMotion, (action) => reading.afterClose(action));
let navigateReading: (url: string, trigger?: Element) => void = (url) => location.assign(url);
let pagination: AbortController | undefined;
function mountPagination() {
  pagination?.abort();
  pagination = new AbortController();
  initPagination((url, button) => {
    if (button.closest("[data-reading-list]")) navigateReading(url, button);
    else location.assign(url);
  }, pagination.signal);
}
for (const event of ["popstate", "hashchange", "pagehide"]) {
  window.addEventListener(event, clearNavigationMotion);
}
document.addEventListener("animationend", (event) => {
  if (event.animationName === "navigation-fade-in") clearNavigationMotion();
});
reducedMotion.addEventListener("change", (event) => {
  if (event.matches) clearNavigationMotion();
});
document.addEventListener("mochi:photo-route", navigation.updateCurrent);
const quickActions = initQuickActions({
  navigateToPost: (url) => navigateReading(url),
  closeNavigation: navigation.closeMenus,
  backToTop: floatingTools.backToTop,
  openComments: (event) => reading.openComments(event),
});
initSearchShortcut(() => {
  quickActions?.close(true);
  navigation.closeMenus();
});

// Safari can carry the dialog's focus ring back to a pointer-operated trigger.
document.addEventListener(
  "pointerdown",
  () => document.documentElement.setAttribute("data-pointer-input", ""),
  { capture: true, passive: true },
);
document.addEventListener(
  "keydown",
  (event) => {
    document.documentElement.removeAttribute("data-pointer-input");
    if (event.key === "Tab") document.activeElement?.removeAttribute("data-reading-return-focus");
  },
  true,
);

document.addEventListener("focusout", (event) => {
  if (event.target instanceof Element) event.target.removeAttribute("data-reading-return-focus");
});
window.addEventListener("pageshow", (event) => {
  const target = document.activeElement;
  if (event.persisted && target?.matches("a[href], button, [tabindex]"))
    target.setAttribute("data-reading-return-focus", "");
});

let scrollScheduled = false;
function updateScroll() {
  scrollScheduled = false;
  geometry.updateScroll();
  floatingTools.updateScroll();
  reading.updateScroll();
}
window.addEventListener(
  "scroll",
  () => {
    if (!scrollScheduled) {
      scrollScheduled = true;
      requestAnimationFrame(updateScroll);
    }
  },
  { passive: true },
);

function initProfileImages() {
  document.querySelectorAll<HTMLImageElement>("[data-profile-image]").forEach((image) => {
    const icon = image.parentElement?.querySelector<SVGElement>("[data-profile-icon]");
    const update = () => {
      image.hidden = image.naturalWidth === 0;
      icon?.toggleAttribute("hidden", !image.hidden);
    };
    image.addEventListener("load", update);
    image.addEventListener("error", update);
    if (image.complete) update();
  });
}

document.querySelectorAll<HTMLButtonElement>("[data-search]").forEach((button) =>
  button.addEventListener("click", (event) => {
    if (searchAvailable()) {
      navigation.closeMenus();
      const wasOpen = searchOpen();
      openSearch();
      if (event.isTrusted && !wasOpen && searchOpen()) playSound("open");
    }
  }),
);
const consoleLink = document.querySelector<HTMLAnchorElement>("[data-console-link]");
const avatar = document.querySelector<HTMLImageElement>("[data-account-avatar]");
if (avatar) {
  if (avatar.complete && avatar.naturalWidth === 0) avatar.hidden = true;
  avatar.addEventListener("error", () => (avatar.hidden = true), { once: true });
}
if (consoleLink) {
  void fetch("/apis/uc.api.halo.run/v1alpha1/users/-", { headers: { Accept: "application/json" } })
    .then(async (response) => {
      if (!response.ok) return;
      const user = (await response.json()) as {
        roles?: Parameters<typeof canAccessConsole>[0];
      };
      if (Array.isArray(user.roles) && canAccessConsole(user.roles)) consoleLink.hidden = false;
    })
    .catch(() => {});
}

document.addEventListener("keydown", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (event.key === "Escape") {
    navigation.handleEscape(event);
    return;
  }
  if (
    event.key.toLowerCase() !== "d" ||
    !event.shiftKey ||
    event.ctrlKey ||
    event.altKey ||
    event.metaKey ||
    event.repeat ||
    event.isComposing
  )
    return;
  if (
    event
      .composedPath()
      .some(
        (node) =>
          node instanceof HTMLElement &&
          (node.matches("input, textarea, select") || node.isContentEditable),
      )
  )
    return;
  event.preventDefault();
  appearance.toggleScheme();
});

document.addEventListener("click", (event) => {
  if (event.target instanceof Element) navigation.closeOutsideMenus(event.target);
});

onPageMount((signal) => {
  reading = initReading(playSound, reducedMotion, signal);
  signal.addEventListener(
    "abort",
    () => {
      navigation.closeMenus();
      quickActions?.close();
    },
    { once: true },
  );
  navigation.updateCurrent();
  if (document.querySelector(".home-hero")) {
    void import("./home").then(({ initHome }) => {
      if (!signal.aborted) initHome(signal);
    });
  }
  const writing = document.querySelector<HTMLElement>("[data-writing-card]");
  if (writing) {
    void import("./writing-card").then(({ mountWritingCard }) => {
      if (!signal.aborted) mountWritingCard(writing, signal);
    });
  }
  initProfileImages();
  initSocialLinks();
  document.querySelectorAll<HTMLElement>(".prose").forEach((root) => initCodeBlocks(root));
  document.querySelectorAll<HTMLElement>(".comment-body").forEach(initCommentInputSize);
  // 按日历日期计算，避免夏令时造成一天少算或多算。
  document.querySelectorAll<HTMLElement>("[data-site-start]").forEach((element) => {
    const days = runningDays(element.dataset.siteStart ?? "");
    const value = element.querySelector("[data-uptime-days]");
    if (days === null || !value) return;
    value.textContent = String(days);
    element.hidden = false;
  });

  initTagCloud(signal);
  mountPagination();
  signal.addEventListener("abort", () => pagination?.abort(), { once: true });

  document.querySelectorAll<HTMLElement>(".prose").forEach(initProse);
  initArticleImages(signal);
  document.querySelectorAll<HTMLImageElement>(".post-cover").forEach(initImageGlow);

  if (document.querySelector("[data-post-actions]")) {
    void import("./post-interactions").then(({ initPostInteractions }) => {
      if (!signal.aborted) initPostInteractions(signal);
    });
  }
  updateScroll();
});

if (document.querySelector("[data-photo-gallery]")) void import("./photos");
if (document.querySelector(".moments-feed")) void import("./moments");
if (document.querySelector(".links-page")) void import("./links");
if (document.querySelector("[data-message-page]")) void import("./message");
if (document.querySelector("[data-friend-feed]")) void import("./friend-feed");
const untrackedPage = document.querySelector(
  "[data-reading-list], [data-reading-gallery], .links-page[data-reading-links]",
);
if (
  window.top === window &&
  (untrackedPage ||
    document.querySelector(
      ".post-page[data-reader-post], [data-reading-page], [data-reading-home], [data-message-page][data-reading-message]",
    ))
) {
  // After Back rebuilds a pushed page, a second Back can change its URL
  // before the lazy Swup listener is installed.
  const startup = new AbortController();
  if (history.state?.source === "swup") {
    const response = performance.getEntriesByType("navigation")[0];
    const rendered = new URL(response?.name || location.href);
    const followHistory = () => {
      if (location.pathname === rendered.pathname && location.search === rendered.search) return;
      startup.abort();
      location.reload();
    };
    window.addEventListener("popstate", followHistory, { signal: startup.signal });
    followHistory();
  }
  const start = () => {
    void import("./reading-navigation").then(({ initReadingNavigation }) => {
      if (startup.signal.aborted) return;
      const navigate = initReadingNavigation(
        () => {
          navigation.closeMenus();
          quickActions?.leavePage();
        },
        () => {
          navigation.updateCurrent();
          mountPagination();
          updateScroll();
        },
      );
      if (navigate) {
        startup.abort();
        navigateReading = navigate;
      }
    });
  };
  if (untrackedPage || document.readyState === "complete") start();
  else window.addEventListener("load", start, { once: true });
}
