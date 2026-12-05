import { initAccentPicker } from "./accent-picker";
import { initHomePhotos } from "./home-photos";
import { initHomeProjects } from "./home-projects";

export function initHome(signal: AbortSignal) {
  const photos = document.querySelector<HTMLElement>("[data-home-photos]");
  if (photos) initHomePhotos(photos, signal);

  const projects = document.querySelector<HTMLElement>(".home-projects");
  if (projects) initHomeProjects(projects, signal);

  const picker = document.querySelector<HTMLElement>("[data-accent-picker]");
  if (picker) initAccentPicker(picker, signal);

  document.querySelectorAll<HTMLElement>("[data-tool-color]").forEach((item) => {
    const color = item.dataset.toolColor;
    if (color && CSS.supports("color", color)) item.style.setProperty("--tool-hover", color);
  });
}
