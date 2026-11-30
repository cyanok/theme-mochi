import "../css/main.css";
import { initAppearance } from "./appearance";
import "./social-links";
import { initCodeBlocks } from "./code-blocks";
import { initCommentInputSize } from "./comment-input-size";
import { initArticleImages } from "./content-images";
import { initFloatingTools } from "./floating-tools";
import { initLoginDialog } from "./login-dialog";
import { initNavigation } from "./navigation";
import { initPageGeometry } from "./page-geometry";
import { initPagination } from "./pagination";
import { canAccessConsole } from "./permissions";
import { initImageGlow, initProse } from "./prose";
import { initQuickActions } from "./quick-actions";
import { initReading } from "./reading";
import { initSearchShortcut, openSearch, searchAvailable, searchOpen } from "./search";
import { runningDays } from "./site-days";
import { createSoundPlayer } from "./sound";
import { initTagCloud } from "./tag-cloud";
import { initToasts } from "./toast";

import authFormStyle from "../css/auth-form.css?url";

// Existing content does not wait for optional syntax coloring or unrelated controls.
document.querySelectorAll<HTMLElement>(".prose").forEach((root) => initCodeBlocks(root));
const geometry = initPageGeometry();
initToasts();
document.querySelectorAll<HTMLElement>(".comment-body").forEach(initCommentInputSize);
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const playSound = createSoundPlayer();
const appearance = initAppearance(playSound);
const navigation = initNavigation(playSound);
initLoginDialog(navigation.closeMenus, authFormStyle);
const reading = initReading(playSound, reducedMotion);
const floatingTools = initFloatingTools(reducedMotion, reading.afterClose);
const quickActions = initQuickActions({
  closeNavigation: navigation.closeMenus,
  backToTop: floatingTools.backToTop,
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
  () => document.documentElement.removeAttribute("data-pointer-input"),
  true,
);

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
updateScroll();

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
if (consoleLink) {
  void fetch("/apis/uc.api.halo.run/v1alpha1/users/-", { headers: { Accept: "application/json" } })
    .then(async (response) => {
      if (!response.ok) return;
      const user = (await response.json()) as {
        roles?: Parameters<typeof canAccessConsole>[0];
        user?: { spec?: { avatar?: string } };
      };
      if (Array.isArray(user.roles) && canAccessConsole(user.roles)) consoleLink.hidden = false;
      const icon = document.querySelector("[data-account-icon]");
      const avatarUrl = user.user?.spec?.avatar;
      if (!avatarUrl) {
        const fallback = document.querySelector<HTMLElement>("[data-account-default]");
        if (fallback) {
          fallback.hidden = false;
          icon?.setAttribute("hidden", "");
        }
        return;
      }
      const avatar = document.querySelector<HTMLImageElement>("[data-account-avatar]");
      if (avatar) {
        avatar.addEventListener(
          "load",
          () => {
            avatar.hidden = false;
            icon?.setAttribute("hidden", "");
          },
          { once: true },
        );
        avatar.src = avatarUrl;
      }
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

// 按日历日期计算，避免夏令时造成一天少算或多算。
document.querySelectorAll<HTMLElement>("[data-site-start]").forEach((element) => {
  const days = runningDays(element.dataset.siteStart ?? "");
  const value = element.querySelector("[data-uptime-days]");
  if (days === null || !value) return;
  value.textContent = String(days);
  element.hidden = false;
});

initTagCloud();
initPagination();

document.querySelectorAll<HTMLElement>(".prose").forEach(initProse);
initArticleImages();
document.querySelectorAll<HTMLImageElement>(".post-cover").forEach(initImageGlow);
