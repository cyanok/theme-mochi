/** Keep the plugin's rich text readable while collecting its images below the text. */
export function prepareMomentMedia(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>(".moment-card:not([data-media-ready])").forEach((card) => {
    const text = card.querySelector<HTMLElement>(".moment-text");
    const media = card.querySelector<HTMLElement>(".moment-media")!;
    // Tags are rendered from spec.tags in the header; the editor also embeds tag links in HTML.
    text?.querySelectorAll("a.tag").forEach((node) => node.remove());
    const images = document.createDocumentFragment();
    text?.querySelectorAll<HTMLImageElement>("img").forEach((image, index) => {
      const figure = document.createElement("figure");
      const link = document.createElement("a");
      const original = image.closest<HTMLAnchorElement>("a[href]");
      link.href = original?.href ?? image.src;
      link.target = "_blank";
      link.rel = "noopener";
      image.removeAttribute("width");
      image.removeAttribute("height");
      image.removeAttribute("style");
      image.sizes = "(max-width: 480px) 140px, 220px";
      image.loading = "lazy";
      if (!image.alt)
        image.alt =
          image.closest("figure")?.querySelector("figcaption")?.textContent?.trim() ||
          (media.dataset.photo ?? "").replace("{0}", String(index + 1));
      link.append(image);
      figure.append(link);
      images.append(figure);
    });
    media.prepend(images);
    text?.querySelectorAll("figcaption").forEach((node) => node.remove());
    // Remove only empty wrappers left by extracted media and editor tag paragraphs.
    const wrappers = text?.querySelectorAll("p, figure, a, div, span, blockquote") ?? [];
    [...wrappers].reverse().forEach((node) => {
      if (!node.textContent?.trim() && !node.querySelector("img, video, audio, iframe, svg, hr"))
        node.remove();
    });
    if (text && !text.textContent?.trim() && !text.children.length) text.hidden = true;
    media.querySelectorAll<HTMLElement>("figure").forEach((figure) => {
      const image = figure.querySelector("img");
      if (image && media.children.length === 1) image.sizes = "120px";
      if (!figure.querySelector("[data-media-error]")) {
        const error = document.createElement("p");
        error.className = "form-help";
        error.dataset.mediaError = "";
        error.hidden = true;
        error.setAttribute("role", "status");
        error.textContent = media.dataset.error ?? "";
        figure.append(error);
      }
    });
    card.dataset.mediaReady = "true";
  });
}
