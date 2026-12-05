export function backToTopBehavior(
  reducedMotion = matchMedia("(prefers-reduced-motion: reduce)"),
): ScrollBehavior {
  return reducedMotion.matches || document.documentElement.dataset.motion === "reduced"
    ? "instant"
    : "smooth";
}

export function initFloatingTools(
  reducedMotion: MediaQueryList,
  afterReadingClose: (action: () => void) => void,
) {
  const root = document.documentElement;
  function backToTop() {
    afterReadingClose(() => {
      const heading = document.querySelector<HTMLElement>(".page-header h1");
      if (heading) {
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }
      window.scrollTo({ top: 0, behavior: backToTopBehavior(reducedMotion) });
    });
  }
  document
    .querySelectorAll("[data-back-top]")
    .forEach((button) => button.addEventListener("click", backToTop));
  function updateKeyboardState() {
    const viewport = window.visualViewport;
    root.classList.toggle(
      "keyboard-open",
      // Pinch zoom also shrinks the visual viewport; compare at the layout scale.
      !!viewport && window.innerHeight - viewport.height * viewport.scale > 150,
    );
  }
  window.visualViewport?.addEventListener("resize", updateKeyboardState);
  document.addEventListener("focusin", (event) => {
    root.classList.toggle(
      "editing",
      event.composedPath().some(
        (node) =>
          node instanceof HTMLElement &&
          (node.matches("input,textarea") || node.isContentEditable) &&
          // A compact page-number field should not hide page navigation tools.
          !node.closest("[data-page-jump]"),
      ),
    );
  });
  document.addEventListener("focusout", (event) => {
    // 下一次 focusin 会判断新的编辑目标；这里不穿透插件的 Shadow DOM。
    if (event.relatedTarget === null) root.classList.remove("editing");
  });
  const buttons = document.querySelectorAll<HTMLElement>("[data-back-top]");
  let footerVisible = false;
  function updateScroll() {
    buttons.forEach((button) => {
      button.inert = scrollY <= 400 || footerVisible;
    });
  }
  const footer = document.querySelector(".footer-base");
  if (footer) {
    new IntersectionObserver((entries) => {
      // Resizing and scrolling can queue several changes for this one target.
      for (const entry of entries) footerVisible = entry.isIntersecting;
      root.toggleAttribute("data-footer-visible", footerVisible);
      updateScroll();
    }).observe(footer);
  }

  return { updateScroll, backToTop };
}
