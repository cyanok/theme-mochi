export function initTagCloud(signal?: AbortSignal) {
  const tagCloud = document.querySelector<HTMLElement>("[data-tag-cloud]");
  const tagToggle = document.querySelector<HTMLButtonElement>("[data-tag-toggle]");
  if (tagCloud && tagToggle) {
    const items = [...tagCloud.children] as HTMLElement[];
    let expanded = false;
    let collapsedItems: HTMLElement[] = [];
    function applyTags() {
      items.forEach((item) => {
        item.hidden = !expanded && collapsedItems.includes(item);
      });
      tagToggle!.setAttribute("aria-expanded", String(expanded));
      tagToggle!.textContent = expanded
        ? (tagToggle!.dataset.collapseLabel ?? "")
        : (tagToggle!.dataset.expandLabel ?? "").replace("%count%", String(collapsedItems.length));
    }
    function measureTags() {
      if (!tagCloud!.getClientRects().length) return;
      items.forEach((item) => {
        item.hidden = false;
      });
      const rows = [...new Set(items.map((item) => item.offsetTop))];
      // 四行以内全部展示；明显溢出时折叠到三行，隐藏项同时退出键盘导航。
      collapsedItems = rows.length > 4 ? items.filter((item) => item.offsetTop > rows[2]) : [];
      tagToggle!.hidden = collapsedItems.length === 0;
      applyTags();
    }
    tagToggle.addEventListener("click", () => {
      expanded = !expanded;
      applyTags();
    });
    let lastWidth = 0;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width === lastWidth) return;
      lastWidth = entry.contentRect.width;
      measureTags();
    });
    observer.observe(tagCloud);
    signal?.addEventListener("abort", () => observer.disconnect(), { once: true });
    void document.fonts.ready.then(measureTags);
  }
}
