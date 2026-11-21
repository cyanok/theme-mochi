type SearchModal = HTMLElement & { open: boolean; close: () => void };

declare global {
  interface Window {
    SearchWidget?: { open: () => void };
  }
}

export function searchAvailable() {
  return (
    !!document.querySelector("[data-search]") && typeof window.SearchWidget?.open === "function"
  );
}

// Search 1.8 exports this custom element's open property and close method.
// Keep integration on its public host, without reading or editing the shadow tree.
function searchModal() {
  const modal = document.querySelector<SearchModal>("search-modal");
  return modal && typeof modal.open === "boolean" && typeof modal.close === "function"
    ? modal
    : null;
}

export function searchOpen() {
  return searchModal()?.open === true;
}

export function openSearch() {
  if (searchAvailable()) window.SearchWidget!.open();
}

export function initSearchShortcut(beforeOpen: () => void) {
  // Authentication pages do not have a theme search entry.
  if (!document.querySelector("[data-search]")) return;
  window.addEventListener("keydown", (event) => {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      event.shiftKey ||
      event.key.toLowerCase() !== "f" ||
      !(event.ctrlKey !== event.metaKey) ||
      !searchAvailable()
    )
      return;
    const modal = searchModal();
    if (!modal) return; // Without the public close contract, keep browser Find available.
    if (modal.open) {
      if (event.repeat) event.preventDefault();
      else modal.close(); // Leave this real key event uncancelled for the browser's Find command.
      return;
    }
    if (event.repeat || document.querySelector("dialog[open]")) return;
    if (
      event
        .composedPath()
        .some(
          (node) =>
            node instanceof Element &&
            (node.localName.includes("-") ||
              node.matches(
                'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], .comment-body, .plugin-content, [data-native-context]',
              )),
        )
    )
      return;
    event.preventDefault();
    beforeOpen();
    openSearch();
  });
}
