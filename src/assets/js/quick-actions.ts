import { randomPost } from "./random-post";
import { openSearch, searchAvailable, searchOpen } from "./search";
import { articleShareUrl } from "./share-links";
import { showToast } from "./toast";

type QuickActions = {
  closeNavigation: () => void;
  backToTop: () => void;
  navigateToPost: (url: string) => void;
  openComments: (event: MouseEvent) => void;
};

export function initQuickActions(actions: QuickActions) {
  const menu = document.querySelector<HTMLElement>("[data-quick-actions]");
  if (!menu || !menu.showPopover) return;
  const items = [...menu.querySelectorAll<HTMLButtonElement>("[role=menuitem]")];
  const item = (name: string) => items.find((button) => button.dataset.quickAction === name);
  const help = document.querySelector<HTMLDialogElement>("#quick-help")!;
  const copyDialog = document.querySelector<HTMLDialogElement>("#quick-copy")!;
  let origin = document.querySelector<HTMLElement>("#main-content")!;
  let dialogOrigin = origin;
  let openScrollX = 0;
  let openScrollY = 0;
  let copying = false;
  let generation = 0;
  let pending: AbortController | undefined;
  let selectedText = "";
  let linkUrl = "";
  let imageUrl = "";
  let restoreEditorSelection: (() => void) | undefined;
  const nativeArea =
    'video, audio, canvas, iframe, object, embed, select, [role="combobox"], .plugin-content, .mermaid, .katex, [data-native-context], dialog, [popover], [aria-modal="true"]';

  // Only the public comment host is allowed through a component boundary. Inspect
  // the event's exposed path, never query or mutate a plugin's shadow tree.
  function nativePath(path: EventTarget[]) {
    const commentRoot = path.find(
      (node): node is ShadowRoot =>
        node instanceof ShadowRoot && node.host.matches(".comment-body comment-widget"),
    );
    return path.some((node) => {
      if (node instanceof ShadowRoot) return node !== commentRoot;
      if (!(node instanceof Element)) return false;
      if (node.matches(nativeArea)) return true;
      if (
        node instanceof HTMLInputElement &&
        ![
          "text",
          "search",
          "email",
          "url",
          "tel",
          "password",
          "number",
          "button",
          "submit",
          "reset",
        ].includes(node.type)
      )
        return true;
      return node.localName.includes("-") && node !== commentRoot?.host;
    });
  }
  function nodePath(node: Node) {
    const path: EventTarget[] = [];
    for (
      let current: Node | null = node;
      current;
      current = current instanceof ShadowRoot ? current.host : current.parentNode
    )
      path.push(current);
    return path;
  }
  function selectionRange(root?: Node) {
    const selection = document.getSelection();
    const composed =
      root instanceof ShadowRoot
        ? selection?.getComposedRanges?.({ shadowRoots: [root] })[0]
        : undefined;
    const range = composed
      ? document.createRange()
      : selection?.rangeCount
        ? selection.getRangeAt(0).cloneRange()
        : undefined;
    if (composed && range) {
      range.setStart(composed.startContainer, composed.startOffset);
      range.setEnd(composed.endContainer, composed.endOffset);
    }
    return range;
  }
  function selectionText(path: EventTarget[]) {
    const root = path.find((node): node is ShadowRoot => node instanceof ShadowRoot);
    const range = selectionRange(root);
    if (!range || range.collapsed) return "";
    for (const node of [range.startContainer, range.endContainer]) {
      if (nativePath(nodePath(node))) return "";
    }
    return range.toString();
  }

  function close(restore = false) {
    if (menu!.hidden) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && menu!.contains(active)) active.blur();
    menu!.hidePopover?.();
    menu!.hidden = true;
    items.forEach((button) => {
      button.tabIndex = -1;
    });
    if (restore && origin.isConnected) {
      origin.focus({ preventScroll: true });
      restoreEditorSelection?.();
    }
  }
  const visibleItems = () => items.filter((button) => !button.closest("[hidden]"));
  function focusItem(button: HTMLButtonElement) {
    items.forEach((other) => {
      other.tabIndex = other === button ? 0 : -1;
    });
    button.focus({ preventScroll: true });
    button.scrollIntoView({ block: "nearest" });
  }
  function otherOverlay() {
    return (
      searchOpen() ||
      !!document.querySelector(
        "dialog[open], [popover]:popover-open:not([data-quick-actions]):not([data-toast])",
      ) ||
      [...document.querySelectorAll<HTMLElement>('[aria-modal="true"]')].some(
        (overlay) => overlay.getClientRects().length > 0,
      )
    );
  }
  function open(
    x: number,
    y: number,
    returnTo: HTMLElement,
    context: { link?: string; image?: string; text: string; restore?: () => void },
  ) {
    if (otherOverlay()) return;
    actions.closeNavigation();
    generation++;
    origin = returnTo;
    selectedText = context.text;
    linkUrl = context.link ?? "";
    imageUrl = context.image ?? "";
    restoreEditorSelection = context.restore;
    menu!.querySelector<HTMLElement>("[data-quick-selection]")!.hidden = !selectedText;
    menu!.querySelector<HTMLElement>("[data-quick-link]")!.hidden = !linkUrl;
    menu!.querySelector<HTMLElement>("[data-quick-image]")!.hidden = !imageUrl;
    item("copy")!.hidden = !!linkUrl || !!imageUrl;
    const search = item("search");
    if (search) search.hidden = !searchAvailable();
    const comments = item("comments");
    if (comments) comments.hidden = !document.querySelector(".post-page #comments .comment-body");
    item("back")!.setAttribute("aria-disabled", String(history.length <= 1));
    openScrollX = window.scrollX;
    openScrollY = window.scrollY;
    menu!.hidden = false;
    menu!.showPopover();
    const rect = menu!.getBoundingClientRect();
    menu!.style.setProperty("--quick-height", `${rect.height}px`);
    menu!.style.setProperty(
      "--quick-x",
      `${Math.max(16, Math.min(x, innerWidth - rect.width - 16))}px`,
    );
    menu!.style.setProperty(
      "--quick-y",
      `${Math.max(16, Math.min(y, innerHeight - rect.height - 16))}px`,
    );
    // A pointer-opened menu starts without an active action, even when the
    // browser retains keyboard focus visibility after using developer tools.
    items.forEach((button) => {
      button.tabIndex = -1;
    });
    menu!.focus({ preventScroll: true });
  }

  document.addEventListener("contextmenu", (event) => {
    // Only a mouse secondary click in a supported theme context.
    // Never inspect a component's shadow tree or implement a native-menu surrogate.
    if (event.shiftKey) {
      close(true);
      return;
    }
    if (
      event.defaultPrevented ||
      event.button !== 2 ||
      (event instanceof PointerEvent && event.pointerType !== "mouse") ||
      !matchMedia("(hover: hover) and (pointer: fine)").matches ||
      otherOverlay()
    )
      return;
    const path = event.composedPath();
    if (nativePath(path)) return;
    const field = path.find(
      (node) => node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement,
    );
    const editor = path.find(
      (node): node is HTMLElement =>
        node instanceof HTMLElement &&
        node.matches('[contenteditable]:not([contenteditable="false"])'),
    );
    let text = selectionText(path);
    let restore: (() => void) | undefined;
    if (field) {
      const { selectionStart: start, selectionEnd: end, selectionDirection: direction } = field;
      text =
        field instanceof HTMLInputElement && field.type === "password"
          ? ""
          : start !== null && end !== null
            ? field.value.slice(start, end)
            : "";
      if (start !== null && end !== null)
        restore = () => field.setSelectionRange(start, end, direction ?? undefined);
    } else if (editor) {
      const selection = document.getSelection();
      const range = selectionRange(editor.getRootNode());
      if (range && editor.contains(range.startContainer) && editor.contains(range.endContainer)) {
        text = range.toString();
        restore = () => {
          selection?.removeAllRanges();
          selection?.addRange(range);
        };
      }
    } else if (document.getSelection()?.toString() && !text) return;
    const anchor = path.find((node) => node instanceof HTMLAnchorElement);
    if (anchor && (anchor.hasAttribute("download") || !/^https?:$/.test(anchor.protocol))) return;
    // Avatars inside controls are part of that control, not image targets.
    const image = path.some((node) => node instanceof Element && node.matches("button, summary"))
      ? undefined
      : path.find((node) => node instanceof HTMLImageElement);
    const imageSource = image?.currentSrc || image?.src || "";
    if (image && !/^https?:/.test(imageSource)) return;
    event.preventDefault();
    const active = document.activeElement;
    const target = path.find(
      (node): node is HTMLElement =>
        node instanceof HTMLElement &&
        node.matches("a[href], button, summary, input, textarea, [contenteditable], [tabindex]"),
    );
    // Navigation is closed before opening; restore to its visible outer summary.
    const navigationOrigin = path
      .filter(
        (node): node is HTMLDetailsElement =>
          node instanceof HTMLDetailsElement && node.matches("[data-menu]"),
      )
      .at(-1)
      ?.querySelector<HTMLElement>("summary");
    const returnTo = !menu.hidden
      ? origin
      : (navigationOrigin ??
        field ??
        editor ??
        target ??
        (active instanceof HTMLElement && active !== document.body
          ? active
          : document.querySelector<HTMLElement>("#main-content")!));
    open(event.clientX + 4, event.clientY + 4, returnTo, {
      link: image ? "" : anchor?.href,
      image: imageSource,
      text,
      restore,
    });
  });
  menu.addEventListener("keydown", (event) => {
    const visible = visibleItems();
    const current = visible.indexOf(document.activeElement as HTMLButtonElement);
    let next: number | undefined;
    if (event.key === "ArrowDown") next = (current + 1) % visible.length;
    if (event.key === "ArrowUp")
      next = current < 0 ? visible.length - 1 : (current - 1 + visible.length) % visible.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = visible.length - 1;
    const toolbar = visible.filter((button) => button.closest(".quick-toolbar"));
    const toolbarIndex = toolbar.indexOf(document.activeElement as HTMLButtonElement);
    if (
      (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
      (toolbarIndex >= 0 || current < 0)
    ) {
      const offset = event.key === "ArrowRight" ? 1 : toolbar.length - 1;
      const index =
        toolbarIndex < 0
          ? event.key === "ArrowRight"
            ? 0
            : toolbar.length - 1
          : (toolbarIndex + offset) % toolbar.length;
      next = visible.indexOf(toolbar[index]);
    }
    if (next !== undefined) {
      event.preventDefault();
      focusItem(visible[next]);
    } else if (event.key === "Escape" || event.key === "Tab") {
      if (event.key === "Escape") event.preventDefault();
      event.stopPropagation();
      close(true);
    }
  });
  document.addEventListener("pointerdown", (event) => {
    if (!menu.hidden && !event.composedPath().includes(menu)) close(true);
  });
  document.addEventListener("focusin", (event) => {
    if (!menu.hidden && !event.composedPath().includes(menu)) close();
  });
  document.addEventListener(
    "scroll",
    (event) => {
      // The secondary click may have already scrolled its focusable ancestor.
      // Its queued document event belongs to the viewport where the menu opened.
      if (
        event.target === document &&
        window.scrollX === openScrollX &&
        window.scrollY === openScrollY
      )
        return;
      if (!(event.target instanceof Node && menu.contains(event.target))) close(true);
    },
    { capture: true, passive: true },
  );
  function positionDialog(dialog: HTMLDialogElement) {
    if (!dialog.open) return;
    dialog.style.removeProperty("--quick-dialog-y");
    const floor = parseFloat(getComputedStyle(dialog).top) || 150;
    const height = dialog.getBoundingClientRect().height;
    dialog.style.setProperty(
      "--quick-dialog-y",
      `${Math.max(floor, (innerHeight - height) / 2)}px`,
    );
  }
  function resize() {
    close(true);
    [help, copyDialog].forEach(positionDialog);
  }
  window.addEventListener("resize", resize);
  window.addEventListener("blur", () => close());
  window.visualViewport?.addEventListener("resize", resize);

  for (const dialog of [help, copyDialog]) {
    dialog
      .querySelector("[data-close-quick-dialog]")!
      .addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => {
      document.documentElement.classList.remove("quick-dialog-open");
      dialogOrigin.focus({ preventScroll: true });
      restoreEditorSelection?.();
    });
    dialog.addEventListener("click", (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      )
        dialog.close();
    });
    dialog.addEventListener("keydown", (event) => {
      if (event.key !== "Tab") return;
      const controls = [...dialog.querySelectorAll<HTMLElement>("button, textarea")];
      const first = controls[0];
      const last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
  }
  function openDialog(dialog: HTMLDialogElement, returnTo: HTMLElement) {
    if (otherOverlay()) return;
    dialogOrigin = returnTo;
    dialog.showModal();
    document.documentElement.classList.add("quick-dialog-open");
    positionDialog(dialog);
  }
  menu.addEventListener("click", (event) => {
    const button =
      event.target instanceof Element
        ? event.target.closest<HTMLButtonElement>("[data-quick-action]")
        : null;
    if (!button || button.getAttribute("aria-disabled") === "true") return;
    close(true);
    const returnTo = origin;
    switch (button.dataset.quickAction) {
      case "back":
        history.back();
        break;
      case "reload":
        location.reload();
        break;
      case "top":
        actions.backToTop();
        break;
      case "search":
        openSearch();
        break;
      case "open-link":
        window.open(linkUrl, "_blank", "noopener,noreferrer");
        break;
      case "open-image":
        window.open(imageUrl, "_blank", "noopener,noreferrer");
        break;
      case "comments":
        actions.openComments(event);
        break;
      case "help":
        openDialog(help, returnTo);
        break;
      case "copy":
      case "copy-link":
      case "copy-image":
      case "copy-selection": {
        if (copying) break;
        copying = true;
        const version = generation;
        const selection = button.dataset.quickAction!.endsWith("selection");
        const text = selection
          ? selectedText
          : button.dataset.quickAction === "copy-link"
            ? linkUrl
            : button.dataset.quickAction === "copy-image"
              ? imageUrl
              : articleShareUrl(menu.dataset.permalink || location.href, location.href);
        void (async () => {
          try {
            await navigator.clipboard.writeText(text);
            if (version !== generation) return;
            showToast(
              selection ? menu.dataset.selectionCopied! : menu.dataset.copied!,
              "success",
              menu,
            );
          } catch {
            if (version !== generation || otherOverlay()) return;
            copyDialog.querySelector("h2")!.textContent = selection
              ? menu.dataset.copySelection!
              : button.dataset.quickAction === "copy-image"
                ? button.textContent!.trim()
                : menu.dataset.copyLink!;
            copyDialog.querySelector("label")!.textContent = selection
              ? menu.dataset.copyTextManual!
              : menu.dataset.copyLinkManual!;
            const input = copyDialog.querySelector<HTMLTextAreaElement>("textarea")!;
            input.value = text;
            openDialog(copyDialog, returnTo);
            input.focus();
            input.select();
          } finally {
            copying = false;
          }
        })();
        break;
      }
      case "random": {
        if (pending) break;
        const request = new AbortController();
        pending = request;
        button.setAttribute("aria-busy", "true");
        button.setAttribute("aria-disabled", "true");
        void randomPost(menu.dataset.currentPost ?? "", location.href, request.signal)
          .then((url) => {
            if (request.signal.aborted) return;
            if (url) actions.navigateToPost(url);
            else {
              close(true);
              showToast(menu.dataset.empty!, "error", menu);
            }
          })
          .catch(() => {
            if (!request.signal.aborted) {
              close(true);
              showToast(menu.dataset.error!, "error", menu);
            }
          })
          .finally(() => {
            pending = undefined;
            button.removeAttribute("aria-busy");
            button.removeAttribute("aria-disabled");
          });
        break;
      }
    }
  });
  function leavePage() {
    generation++;
    pending?.abort();
    close();
    if (help.open) help.close();
    if (copyDialog.open) copyDialog.close();
  }
  window.addEventListener("pagehide", leavePage);
  return { close, leavePage };
}
