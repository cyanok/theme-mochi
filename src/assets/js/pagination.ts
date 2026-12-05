import { showToast } from "./toast";

// Halo supplies the route and query; only the page segment is substituted.
export function paginationTarget(value: string, total: number, first: string, pattern: string) {
  const text = value.trim();
  if (!/^\d+$/.test(text)) return null;
  const page = Number(text);
  if (!Number.isSafeInteger(page) || page < 1 || page > total) return null;
  return { page, url: page === 1 ? first : pattern.replace("/page/MOCHI_PAGE", `/page/${page}`) };
}

export function initPagination(
  navigate: (url: string, button: HTMLButtonElement) => void = (url) => window.location.assign(url),
  signal?: AbortSignal,
) {
  document.querySelectorAll<HTMLElement>("[data-page-jump]").forEach((root, index) => {
    const form = root.querySelector<HTMLFormElement>("form")!;
    const field = root.querySelector<HTMLElement>(".page-jump-field")!;
    const input = root.querySelector<HTMLInputElement>("input")!;
    const button = root.querySelector<HTMLButtonElement>("button")!;
    const error = root.querySelector<HTMLElement>(".page-jump-error")!;
    const total = Number(root.dataset.total);
    field.id = `page-jump-field-${index}`;
    error.id = `page-jump-error-${index}`;
    button.setAttribute("aria-controls", field.id);
    input.setAttribute("aria-describedby", error.id);
    let open = false;
    let dismissError: (() => void) | undefined;

    const clearError = () => {
      dismissError?.();
      dismissError = undefined;
      error.textContent = "";
      input.removeAttribute("aria-invalid");
    };
    const setOpen = (value: boolean) => {
      open = value;
      form.classList.toggle("is-open", value);
      field.inert = !value;
      button.setAttribute("aria-expanded", String(value));
      if (!value) {
        clearError();
      }
    };
    form.addEventListener("pointerenter", (event) => {
      if (event.pointerType === "mouse") setOpen(true);
    });
    form.addEventListener("pointerleave", (event) => {
      if (event.pointerType === "mouse" && !form.contains(document.activeElement) && !input.value)
        setOpen(false);
    });
    input.addEventListener("input", clearError);
    button.addEventListener("mousedown", (event) => {
      // WebKit can focus the surrounding main before the submit button receives its click.
      if (event.button === 0 && document.activeElement === input) event.preventDefault();
    });
    form.addEventListener("focusout", (event) => {
      if (event.relatedTarget instanceof Node && !form.contains(event.relatedTarget))
        setOpen(false);
    });
    document.addEventListener(
      "pointerdown",
      (event) => {
        if (open && !root.contains(event.target as Node)) setOpen(false);
      },
      { signal },
    );
    form.addEventListener("keydown", (event) => {
      if (event.isComposing) return;
      if (event.target === input && event.key === "Enter") {
        event.preventDefault();
        form.requestSubmit();
        return;
      }
      if (event.key !== "Escape" || !open) return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      button.focus({ preventScroll: true });
    });
    document.addEventListener(
      "keydown",
      (event) => {
        if (
          event.defaultPrevented ||
          event.isComposing ||
          event.ctrlKey ||
          event.altKey ||
          event.metaKey ||
          event.shiftKey ||
          !/^[0-9]$/.test(event.key)
        )
          return;
        const target = event.target;
        if (
          !(target instanceof HTMLElement) ||
          target.isContentEditable ||
          target === input ||
          (!target.matches("body, main") && !root.contains(target))
        )
          return;
        const rect = root.getBoundingClientRect();
        if (rect.bottom <= 0 || rect.top >= innerHeight) return;
        event.preventDefault();
        setOpen(true);
        input.value = event.key;
        clearError();
        input.focus({ preventScroll: true });
        input.setSelectionRange(input.value.length, input.value.length);
      },
      { signal },
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        // Mobile keyboards need focus in the same user activation that reveals the input.
        input.focus({ preventScroll: true });
        return;
      }
      const target = paginationTarget(
        input.value,
        total,
        root.dataset.firstUrl!,
        root.dataset.pageUrl!,
      );
      if (!target) {
        error.textContent = root.dataset.invalid!;
        input.setAttribute("aria-invalid", "true");
        input.focus({ preventScroll: true });
        dismissError = showToast(root.dataset.invalid!, "error", input);
        return;
      }
      if (target.page === Number(root.dataset.page)) {
        setOpen(false);
        button.focus({ preventScroll: true });
        return;
      }
      navigate(target.url, button);
    });
    root.hidden = false;
  });
}
