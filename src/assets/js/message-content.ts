import createDOMPurify from "dompurify";

/** Render visitor HTML in light DOM so the plugin can select actual paragraphs. */
export function createMessageRenderer(view: typeof window, previewLabel: string) {
  const purifier = createDOMPurify(view);
  const document = view.document;
  const attributes: Record<string, string[]> = {
    a: ["href", "title"],
    img: ["src", "alt", "title", "width", "height", "class"],
  };
  purifier.addHook("uponSanitizeAttribute", (node, attribute) => {
    const tag = node.nodeName.toLowerCase();
    if (!attributes[tag]?.includes(attribute.attrName)) {
      attribute.keepAttr = false;
      return;
    }
    if (attribute.attrName === "href" || attribute.attrName === "src") {
      try {
        const url = new URL(attribute.attrValue, view.location.href);
        const protocols = tag === "a" ? ["http:", "https:", "mailto:"] : ["http:", "https:"];
        attribute.keepAttr =
          Boolean(attribute.attrValue.trim()) && protocols.includes(url.protocol);
      } catch {
        attribute.keepAttr = false;
      }
    }
  });

  return (html: string): DocumentFragment => {
    const fragment = purifier.sanitize(html, {
      ALLOWED_TAGS: [
        "p",
        "br",
        "div",
        "blockquote",
        "ul",
        "ol",
        "li",
        "a",
        "b",
        "strong",
        "em",
        "i",
        "u",
        "s",
        "del",
        "code",
        "pre",
        "span",
        "img",
      ],
      ALLOWED_ATTR: ["href", "src", "alt", "title", "width", "height", "class"],
      ALLOW_ARIA_ATTR: false,
      ALLOW_DATA_ATTR: false,
      RETURN_DOM_FRAGMENT: true,
    });
    // From this point only trusted DOM operations are used; never reparse the cleaned markup.
    for (const link of fragment.querySelectorAll<HTMLAnchorElement>("a[href]")) {
      link.target = "_blank";
      link.rel = "noopener noreferrer nofollow ugc";
    }
    for (const image of fragment.querySelectorAll<HTMLImageElement>("img")) {
      if (!image.hasAttribute("src")) {
        image.replaceWith(document.createTextNode(image.alt));
        continue;
      }
      const title = image.getAttribute("title") ?? "";
      const lottie = title.startsWith("comment-next-lottie:");
      const regular =
        title.startsWith("comment-next-image:") ||
        image.classList.contains("comment-next-image") ||
        image.classList.contains("comment-next-editor-image");
      const width = Number(image.getAttribute("width"));
      const height = Number(image.getAttribute("height"));
      const emote =
        !regular &&
        (image.classList.contains("comment-next-emote-image") ||
          image.classList.contains("comment-next-editor-emote-image") ||
          (width > 0 && width <= 144 && height > 0 && height <= 72));
      image.className = emote ? "message-emote" : "message-image";
      const hasWidth = Number.isFinite(width) && width >= 1;
      const hasHeight = Number.isFinite(height) && height >= 1;
      // A valid pair reserves the intrinsic ratio before loading; CSS keeps height auto.
      const scale = hasWidth && hasHeight ? Math.min(1, 4096 / Math.max(width, height)) : 1;
      if (hasWidth) image.width = Math.max(1, Math.min(4096, Math.round(width * scale)));
      else image.removeAttribute("width");
      if (hasHeight && (hasWidth || lottie))
        image.height = Math.max(1, Math.min(4096, Math.round(height * scale)));
      else image.removeAttribute("height");
      image.loading = "lazy";
      image.decoding = "async";
      if (title.startsWith("comment-next-image:")) {
        try {
          image.title = decodeURIComponent(title.slice("comment-next-image:".length));
        } catch {
          image.removeAttribute("title");
        }
        if (!image.title) image.removeAttribute("title");
      }
      // Preserve stored Lottie metadata for the plugin's existing light-DOM adapter.
      // The theme never creates custom elements from visitor HTML or executes their attributes.
      if (!image.closest("a[href]") && !lottie && !emote) {
        image.tabIndex = 0;
        image.setAttribute("role", "button");
        image.setAttribute(
          "aria-label",
          image.alt ? `${previewLabel}：${image.alt}` : previewLabel,
        );
        image.setAttribute("aria-haspopup", "dialog");
        image.dataset.messagePreview = "";
      }
    }
    // Editor divs and loose text must become paragraphs; an outer li would also quote metadata.
    for (const div of [...fragment.querySelectorAll("div")].reverse()) {
      if (div.querySelector("p,div,blockquote,ul,ol,pre")) div.replaceWith(...div.childNodes);
      else {
        const paragraph = document.createElement("p");
        paragraph.append(...div.childNodes);
        div.replaceWith(paragraph);
      }
    }
    let paragraph: HTMLParagraphElement | undefined;
    // Snapshot the live collection before moving nodes into their paragraphs.
    const nodes = Array.from(fragment.childNodes);
    for (const node of nodes) {
      if (node instanceof view.Element && node.matches("p,blockquote,ul,ol,pre")) {
        paragraph = undefined;
      } else if (paragraph) paragraph.append(node);
      else if (node.nodeType !== 3 || node.textContent?.trim()) {
        paragraph = document.createElement("p");
        fragment.insertBefore(paragraph, node);
        paragraph.append(node);
      } else node.remove();
    }
    return fragment;
  };
}
