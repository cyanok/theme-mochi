import "../css/main.css";
import { initAppearance } from "./appearance";
import "./social-links";
import { initCodeBlocks } from "./code-blocks";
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
import { initSearchShortcut, openSearch, searchAvailable } from "./search";
import { runningDays } from "./site-days";
import { createSoundPlayer } from "./sound";
import { initTagCloud } from "./tag-cloud";
import { initToasts } from "./toast";

import authFormStyle from "../css/auth-form.css?url";

// Existing content does not wait for optional syntax coloring or unrelated controls.
document.querySelectorAll<HTMLElement>(".prose").forEach((root) => initCodeBlocks(root));
const geometry = initPageGeometry();
initToasts();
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
  button.addEventListener("click", () => {
    if (searchAvailable()) {
      navigation.closeMenus();
      openSearch();
      playSound("open");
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
      const avatar = document.querySelector<HTMLImageElement>("[data-account-avatar]");
      const customAvatar = user.user?.spec?.avatar;
      const avatarUrl = customAvatar || avatar?.dataset.defaultAvatar;
      if (avatar && avatarUrl) {
        avatar.dataset.default = String(!customAvatar);
        avatar.addEventListener(
          "load",
          () => {
            avatar.hidden = false;
            document.querySelector<SVGElement>("[data-account-icon]")?.setAttribute("hidden", "");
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

// 原生 click 包含鼠标、触屏及键盘激活；专用动作自己选择音效，避免一次动作播放两次。
document.addEventListener("click", (event) => {
  if (!(event.target instanceof Element)) return;
  const closedMenu = navigation.closeOutsideMenus(event.target);
  const control = event.target.closest<HTMLElement>("a,button,summary");
  if (
    control?.matches(
      "[disabled],[aria-disabled=true],summary,[data-scheme-toggle],[data-open-menu],[data-open-reading],[data-close-dialog],[data-search],[data-upvote]",
    )
  )
    return;
  if (closedMenu) {
    playSound("close");
    return;
  }
  if (!control) return;
  if (control.closest(".prose, .comments")) return;
  playSound("click");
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
