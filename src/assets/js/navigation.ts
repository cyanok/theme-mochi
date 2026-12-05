import type { PlaySound } from "./sound";

export function initNavigation(playSound: PlaySound) {
  const desktopNavigation = matchMedia("(min-width: 768px)");
  const hoverNavigation = matchMedia("(hover: hover) and (pointer: fine)");
  const siteNavigation = document.querySelector<HTMLElement>("#site-navigation");
  function updateCurrent() {
    document.querySelectorAll<HTMLAnchorElement>("#site-navigation a[href]").forEach((link) => {
      if (
        link.origin === location.origin &&
        link.pathname === location.pathname &&
        link.search === location.search &&
        !link.hash
      )
        link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
  }
  const menus = [...document.querySelectorAll<HTMLDetailsElement>("[data-menu]")];
  const soundsOnToggle = (menu: HTMLDetailsElement) =>
    desktopNavigation.matches &&
    siteNavigation?.contains(menu) &&
    !menu.parentElement?.closest("[data-menu]");
  function closeMenu(menu: HTMLDetailsElement, restoreFocus = false) {
    menu.open = false;
    menu.querySelector("summary")?.setAttribute("aria-expanded", "false");
    menu.querySelectorAll<HTMLDetailsElement>("details[open]").forEach((child) => closeMenu(child));
    if (restoreFocus) menu.querySelector("summary")?.focus();
  }
  function openMenu(menu: HTMLDetailsElement) {
    menus
      .filter((other) => other !== menu && !other.contains(menu))
      .forEach((other) => closeMenu(other));
    menu.open = true;
    menu.querySelector("summary")?.setAttribute("aria-expanded", "true");
  }
  menus.forEach((menu) => {
    const trigger = menu.querySelector("summary");
    trigger?.setAttribute("aria-expanded", String(menu.open));
    trigger?.addEventListener("click", (event) => {
      event.preventDefault();
      if (menu.open) {
        closeMenu(menu);
        if (event.isTrusted && soundsOnToggle(menu)) playSound("close");
        return;
      }
      openMenu(menu);
      if (event.isTrusted && soundsOnToggle(menu)) playSound("open");
    });
    if (siteNavigation?.contains(menu) || menu.classList.contains("account-menu")) {
      menu.addEventListener("pointerenter", (event) => {
        if (desktopNavigation.matches && hoverNavigation.matches && event.pointerType === "mouse")
          openMenu(menu);
      });
      menu.addEventListener("pointerleave", (event) => {
        if (
          desktopNavigation.matches &&
          event.pointerType === "mouse" &&
          !(event.relatedTarget instanceof Node && menu.contains(event.relatedTarget)) &&
          !menu.contains(document.activeElement)
        )
          closeMenu(menu);
      });
      menu.addEventListener("focusout", (event) => {
        // Collapsing an inline group during focus transfer moves the pressed sibling before click.
        // The mobile nav handles focus leaving the entire panel.
        if (
          desktopNavigation.matches &&
          event.relatedTarget instanceof Node &&
          !menu.contains(event.relatedTarget)
        )
          closeMenu(menu);
      });
    }
  });
  const menuButton = document.querySelector<HTMLButtonElement>("[data-open-menu]");
  function closeNavigation(restoreFocus = false) {
    siteNavigation?.classList.remove("is-open");
    menuButton?.setAttribute("aria-expanded", "false");
    menus.filter((menu) => siteNavigation?.contains(menu)).forEach((menu) => closeMenu(menu));
    if (restoreFocus) menuButton?.focus();
  }
  siteNavigation?.addEventListener("click", (event) => {
    const link = event.target instanceof Element ? event.target.closest("a") : null;
    if (
      link?.origin === location.origin &&
      !link.hasAttribute("download") &&
      (!link.target || link.target === "_self") &&
      !event.defaultPrevented &&
      event.button === 0 &&
      !(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
    )
      closeNavigation();
  });
  menuButton?.addEventListener("click", (event) => {
    if (siteNavigation?.classList.contains("is-open")) {
      closeNavigation();
      if (event.isTrusted) playSound("close");
    } else {
      menus.forEach((menu) => closeMenu(menu));
      siteNavigation?.classList.add("is-open");
      menuButton.setAttribute("aria-expanded", "true");
      if (event.isTrusted) playSound("open");
    }
  });
  menuButton?.addEventListener("keydown", (event) => {
    if (
      siteNavigation?.classList.contains("is-open") &&
      (event.key === "ArrowDown" || (event.key === "Tab" && !event.shiftKey))
    ) {
      event.preventDefault();
      siteNavigation.querySelector<HTMLElement>("a,summary")?.focus();
    }
  });
  siteNavigation?.addEventListener("focusout", (event) => {
    if (
      !desktopNavigation.matches &&
      event.relatedTarget instanceof Node &&
      !menuButton?.contains(event.relatedTarget) &&
      !siteNavigation.contains(event.relatedTarget)
    )
      closeNavigation();
  });
  desktopNavigation.addEventListener("change", () => {
    closeNavigation();
    menus
      .filter((menu) => menu.open && !menu.getClientRects().length)
      .forEach((menu) => closeMenu(menu));
  });
  function handleEscape(event: KeyboardEvent) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (event.key === "Escape") {
      const current =
        target.closest<HTMLDetailsElement>("details[open]") ?? menus.find((menu) => menu.open);
      if (current) {
        event.preventDefault();
        event.stopPropagation();
        closeMenu(current, true);
        if (event.isTrusted && soundsOnToggle(current)) playSound("close");
      } else if (siteNavigation?.classList.contains("is-open")) {
        event.preventDefault();
        closeNavigation(true);
        if (event.isTrusted) playSound("close");
      }
      return;
    }
  }

  function closeOutsideMenus(target: Element) {
    if (!siteNavigation?.contains(target) && !menuButton?.contains(target)) closeNavigation();
    const opened = menus.filter((menu) => menu.open && !menu.contains(target));
    opened.forEach((menu) => closeMenu(menu));
  }

  return {
    updateCurrent,
    handleEscape,
    closeOutsideMenus,
    closeMenus: () => {
      closeNavigation();
      menus.forEach((menu) => closeMenu(menu));
    },
  };
}
