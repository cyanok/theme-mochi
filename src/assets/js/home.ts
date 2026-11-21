import "../css/pages/home.css";
import "../css/pages/projects.css";
import "../css/pages/home-photos.css";
import "../css/pages/writing-card.css";
import { initAccentPicker } from "./accent-picker";
import { initHomePhotos } from "./home-photos";
import { initHomeProjects } from "./home-projects";

const photos = document.querySelector<HTMLElement>("[data-home-photos]");
if (photos) initHomePhotos(photos);

const projects = document.querySelector<HTMLElement>(".home-projects");
if (projects) initHomeProjects(projects);

const picker = document.querySelector<HTMLElement>("[data-accent-picker]");
if (picker) initAccentPicker(picker);

document.querySelectorAll<HTMLElement>("[data-tool-color]").forEach((item) => {
  const color = item.dataset.toolColor;
  if (color && CSS.supports("color", color)) item.style.setProperty("--tool-hover", color);
});
document.querySelectorAll<HTMLElement>("[data-tool-icon]").forEach((icon) => {
  icon.style.maskImage = `url("${icon.dataset.toolIcon}")`;
  icon.parentElement?.classList.add("has-tool-icon");
});

const writing = document.querySelector<HTMLElement>("[data-writing-card]");
if (writing) {
  void import("./post-statistics").then(({ createStatisticsLoader }) => {
    const statistics = createStatisticsLoader(writing.dataset.today!);
    void import("./writing-card").then(({ initWritingCard }) =>
      initWritingCard(writing, statistics.load),
    );
    window.addEventListener("pagehide", () => statistics.cancel());
  });
}
