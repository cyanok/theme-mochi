export function clearNavigationMotion() {
  document.querySelector("[data-navigation-enter]")?.removeAttribute("data-navigation-enter");
}

export function showNavigationMotion(content: Element | null) {
  if (
    document.documentElement.dataset.motion === "reduced" ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;
  content?.setAttribute("data-navigation-enter", "");
}
