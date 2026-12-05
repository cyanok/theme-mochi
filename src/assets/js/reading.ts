import { clearNavigationMotion } from "./navigation-motion";
import { initReadingDrawer } from "./reading-drawer";
import type { PlaySound } from "./sound";

export function followAnchor(event: MouseEvent, hash: string, focusDestination: () => void) {
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
    return;
  event.preventDefault();
  const entry = history.state;
  const state =
    entry?.source === "swup"
      ? { ...entry, url: location.pathname + location.search + hash }
      : entry;
  history.replaceState(state, "", hash);
  focusDestination();
}

export function initReading(
  playSound: PlaySound,
  reducedMotion: MediaQueryList,
  signal?: AbortSignal,
) {
  const readingDialog = document.querySelector<HTMLDialogElement>("#reading-dialog");
  const readingTools = document.querySelector<HTMLElement>("#reading-tools");
  const readingPanels = document.querySelector<HTMLElement>(".reading-panels");
  const drawer =
    readingDialog && readingTools && readingPanels
      ? initReadingDrawer(
          readingDialog,
          readingTools,
          readingPanels,
          reducedMotion,
          playSound,
          revealActiveHeading,
          showAllHeadings,
          signal,
        )
      : null;
  function afterClose(action: () => void) {
    if (drawer) drawer.afterClose(action);
    else action();
  }
  function focusDestination(target: HTMLElement) {
    clearNavigationMotion();
    // dialog close restores the trigger first; the destination receives focus afterwards.
    afterClose(() => {
      if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
      target.scrollIntoView({ behavior: "instant", block: "start" });
      target.dispatchEvent(new window.Event("mochi:reading-anchor"));
    });
  }

  const headings = [
    ...document.querySelectorAll<HTMLElement>("#article-content :is(h2,h3,h4,h5,h6)"),
  ].filter((heading) => heading.textContent?.trim());
  const tocList = document.querySelector<HTMLOListElement>("[data-toc-list]");
  const tocLinks: HTMLAnchorElement[] = [];
  const desktopToc = matchMedia("(min-width: 1024px)");
  const entries: {
    level: number;
    item: HTMLLIElement;
    row: HTMLDivElement;
    parent?: number;
    children?: HTMLOListElement;
    toggle?: HTMLButtonElement;
    expanded?: boolean;
  }[] = [];
  const toggleTemplate = document.querySelector<HTMLTemplateElement>("[data-toc-toggle]");
  let allHeadings = false;
  function renderGroup(entry: (typeof entries)[number], index: number) {
    if (!entry.children || !entry.toggle) return;
    const expanded = allHeadings || Boolean(entry.expanded);
    entry.children.hidden = !desktopToc.matches && !expanded;
    entry.toggle.hidden = allHeadings;
    entry.toggle.setAttribute("aria-expanded", String(expanded));
    const label = expanded
      ? toggleTemplate?.dataset.collapseLabel
      : toggleTemplate?.dataset.expandLabel;
    entry.toggle.setAttribute("aria-label", `${label ?? ""}: ${headings[index].textContent}`);
  }
  function setExpanded(index: number, expanded: boolean) {
    const entry = entries[index];
    entry.expanded = expanded;
    renderGroup(entry, index);
  }
  function showAllHeadings(show: boolean) {
    const focused = document.activeElement;
    allHeadings = show;
    entries.forEach(renderGroup);
    if (show) {
      const index = entries.findIndex((entry) => entry.toggle === focused);
      tocLinks[index]?.focus({ preventScroll: true });
    } else {
      let hidden = focused?.closest(".toc-children[hidden]");
      if (!hidden) return;
      let ancestor = hidden.parentElement?.closest(".toc-children[hidden]");
      while (ancestor) {
        hidden = ancestor;
        ancestor = hidden.parentElement?.closest(".toc-children[hidden]");
      }
      hidden.previousElementSibling?.querySelector("a")?.focus({ preventScroll: true });
    }
  }
  if (tocList) {
    const empty = document.querySelector<HTMLElement>("[data-toc-empty]");
    if (empty) {
      empty.textContent = empty.dataset.emptyText ?? "";
      empty.hidden = headings.length > 0;
    }
    headings.forEach((heading, index) => {
      if (!heading.id) {
        let id = `mochi-heading-${index + 1}`;
        while (document.getElementById(id)) id += "-section";
        heading.id = id;
      }
      const item = document.createElement("li");
      const row = document.createElement("div");
      row.className = "toc-row";
      const level = Number(heading.tagName.slice(1));
      const parent = entries.findLastIndex((entry) => entry.level < level);
      const entry = { level, item, row, parent: parent >= 0 ? parent : undefined };
      entries.push(entry);
      item.dataset.headingLevel = heading.tagName.slice(1);
      item.style.setProperty(
        "--heading-depth",
        String(Math.min(Number(heading.tagName.slice(1)) - 2, 3)),
      );
      const link = document.createElement("a");
      link.href = `#${encodeURIComponent(heading.id)}`;
      link.textContent = heading.textContent;
      link.addEventListener("click", (event) => {
        followAnchor(event, link.hash, () => {
          heading.dataset.tocDestination = "";
          focusDestination(heading);
        });
      });
      row.append(link);
      item.append(row);
      if (parent >= 0 && toggleTemplate) {
        const parentEntry = entries[parent];
        if (!parentEntry.children) {
          const children = document.createElement("ol");
          children.className = "toc-children";
          let id = `mochi-toc-children-${parent}`;
          while (document.getElementById(id)) id += "-group";
          children.id = id;
          const toggle = toggleTemplate.content.firstElementChild!.cloneNode(
            true,
          ) as HTMLButtonElement;
          toggle.setAttribute("aria-controls", id);
          parentEntry.children = children;
          parentEntry.toggle = toggle;
          parentEntry.row.append(toggle);
          parentEntry.item.append(children);
          setExpanded(parent, false);
          toggle.addEventListener("click", () => {
            setExpanded(parent, Boolean(children.hidden));
            drawer?.refreshContent();
          });
        }
        parentEntry.children.append(item);
      } else tocList.append(item);
      tocLinks.push(link);
    });
  }
  desktopToc.addEventListener(
    "change",
    () => {
      entries.forEach(renderGroup);
      revealActiveHeading();
    },
    { signal },
  );
  function openComments(event: MouseEvent) {
    const comments = document.getElementById("comments");
    if (comments) followAnchor(event, "#comments", () => focusDestination(comments));
  }
  document.querySelectorAll<HTMLAnchorElement>("[data-comment-jump]").forEach((link) => {
    const target = document.getElementById(link.hash.slice(1));
    if (target)
      link.addEventListener(
        "click",
        (event) => followAnchor(event, link.hash, () => focusDestination(target)),
        { signal },
      );
  });
  let activeHeading = -1;
  function updateScroll() {
    let next = headings.length ? 0 : -1;
    headings.forEach((heading, index) => {
      if (heading.getBoundingClientRect().top <= 112) next = index;
    });
    if (next === activeHeading) return;
    activeHeading = next;
    tocLinks.forEach((link, index) => {
      if (index === next) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });
    revealActiveHeading();
  }
  function revealActiveHeading() {
    let parent = entries[activeHeading]?.parent;
    let expanded = false;
    while (parent !== undefined) {
      if (entries[parent].children?.hidden) {
        setExpanded(parent, true);
        expanded = true;
      }
      parent = entries[parent].parent;
    }
    if (expanded) drawer?.refreshContent();
    const activeLink = tocLinks[activeHeading];
    const scrollContainer = readingDialog?.open ? readingPanels : tocList;
    if (scrollContainer && activeLink && tocList && tocList.clientHeight > 0) {
      const listBounds = scrollContainer.getBoundingClientRect();
      const bounds = activeLink.getBoundingClientRect();
      if (bounds.top < listBounds.top || bounds.bottom > listBounds.bottom) {
        scrollContainer.scrollTop += bounds.top - listBounds.top - scrollContainer.clientHeight / 2;
      }
    }
  }

  return { updateScroll, afterClose, openComments };
}
