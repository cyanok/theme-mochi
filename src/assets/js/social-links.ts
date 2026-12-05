export function initSocialLinks() {
  document.querySelectorAll<HTMLElement>("[data-social-color]").forEach((link) => {
    const color = link.dataset.socialColor;
    if (color && CSS.supports("color", color)) link.style.setProperty("--social-hover", color);
  });

  document.querySelectorAll<HTMLElement>("[data-social-icon]").forEach((icon) => {
    icon.style.maskImage = `url("${icon.dataset.socialIcon}")`;
    icon.classList.add("is-tinted");
  });
}
