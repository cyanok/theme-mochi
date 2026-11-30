const markdownTaskCheckbox =
  ':is(li.task-list-item, li.task-list-item > p:first-child) > input[type="checkbox"]';
const editorTaskCheckbox =
  'ul[data-type="taskList"] > li[data-type="taskItem"] > label > input[type="checkbox"]';
const footnoteLinks =
  ':is(.footnote-ref > a, sup > a[aria-describedby="footnote-label"], a[data-footnote-ref], a.footnote-backref, a.data-footnote-backref, a[data-footnote-backref])[href^="#"]';

function initFootnoteLinks(root: HTMLElement) {
  const doc = root.ownerDocument;
  for (const link of root.querySelectorAll<HTMLAnchorElement>(footnoteLinks)) {
    let id: string;
    try {
      id = decodeURIComponent(link.hash.slice(1));
    } catch {
      continue;
    }
    if (!id) continue;

    let target = doc.getElementById(id);
    if (!root.contains(target)) {
      // Halo can prefix a rendered ID in addition to the prefix already present in the link.
      target = doc.getElementById(`user-content-${id}`);
    }
    if (!target || !root.contains(target)) continue;
    if (target.id !== id) link.setAttribute("href", `#${encodeURIComponent(target.id)}`);
    target.setAttribute("data-prose-footnote", "");
    if (!target.matches("a[href], [tabindex]")) target.tabIndex = -1;
  }
}

// Enhance Halo's rendered HTML in place; keep media and table cells intact.
export function initProse(root: HTMLElement) {
  const doc = root.ownerDocument;
  root
    .querySelectorAll<HTMLInputElement>(`${editorTaskCheckbox}, ${markdownTaskCheckbox}`)
    .forEach((checkbox) => {
      checkbox.disabled = true;
    });
  initFootnoteLinks(root);
  root.querySelectorAll<HTMLTableElement>("table").forEach((table) => {
    if (table.closest(".prose-table")) return;
    const existing = table.parentElement?.classList.contains("halo-table-wrapper");
    const wrapper = existing ? table.parentElement! : doc.createElement("div");
    wrapper.classList.add("prose-table");
    wrapper.tabIndex = 0;
    wrapper.setAttribute("role", "region");
    wrapper.setAttribute(
      "aria-label",
      doc.documentElement.lang.startsWith("zh")
        ? "表格，可横向滚动"
        : "Table, horizontally scrollable",
    );
    if (!existing) {
      table.before(wrapper);
      wrapper.append(table);
    }
  });

  root.querySelectorAll<HTMLAnchorElement>("a[href]").forEach((link) => {
    if (link.querySelector("img, svg") || !link.textContent?.trim()) return;
    if (!URL.canParse(link.href, doc.baseURI)) return;
    const url = new URL(link.href, doc.baseURI);
    if (!/^https?:$/.test(url.protocol) || url.origin === new URL(doc.baseURI).origin) return;
    const icon = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("aria-hidden", "true");
    icon.classList.add("prose-external-icon");
    const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
    // MingCute external-link-line; keep the authored target and rel policy.
    path.setAttribute(
      "d",
      "M5.006 8.006v10.988h10.988l.006-.051V13c.042-.639.603-1.142 1.259-.966c.453.122.711.515.741.966v6c-.029.799-.474 1.524-1.224 1.84c-.247.104-.509.15-.776.16H5c-.569-.021-1.103-.239-1.487-.667C3.18 19.961 3.018 19.494 3 19V8c.01-.267.056-.529.16-.776C3.476 6.474 4.201 6.029 5 6h6c.451.03.844.288.966.741c.176.656-.327 1.217-.966 1.259H5.057ZM17.586 5H15c-1.204-.079-1.357-1.672-.259-1.966L15 3h5c.271.018.511.096.707.293c.197.196.275.436.293.707v5l-.034.259c-.294 1.098-1.887.945-1.966-.259V6.414l-8.293 8.293c-.409.359-1.01.404-1.414 0s-.359-1.005 0-1.414Z",
    );
    icon.append(path);
    link.append(icon);
  });

  root.querySelectorAll<HTMLImageElement>("img").forEach(initImageGlow);
}

export function initImageGlow(image: HTMLImageElement) {
  const doc = image.ownerDocument;
  if (image.closest(".prose-image, table, button")) return;
  const enhance = () => {
    // Inline emoji, broken images and tiny badges do not need an immersive backdrop.
    if (!image.naturalWidth || image.width < 96 || image.height < 64) return;
    const target = image.closest("picture") ?? image;
    let wrapper = target.parentElement;
    if (!wrapper?.classList.contains("prose-image")) {
      wrapper = doc.createElement("span");
      wrapper.className = "prose-image";
      if (image.classList.contains("post-cover")) wrapper.classList.add("post-cover-frame");
      target.before(wrapper);
      wrapper.append(target);
      const glow = doc.createElement("span");
      glow.className = "prose-image-glow";
      glow.setAttribute("aria-hidden", "true");
      wrapper.prepend(glow);
    }
    const glow = wrapper.querySelector<HTMLElement>(".prose-image-glow");
    if (glow) glow.style.backgroundImage = `url(${JSON.stringify(image.currentSrc || image.src)})`;
  };
  image.addEventListener("load", enhance);
  if (image.complete) enhance();
}
