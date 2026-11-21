type ToastKind = "success" | "error";
const controllers = new WeakMap<Document, ReturnType<typeof createToasts>>();

function createToasts(doc: Document) {
  const toast = doc.querySelector<HTMLElement>("[data-toast]");
  if (!toast) return;
  const win = doc.defaultView!;
  const message = toast.querySelector<HTMLElement>("[data-toast-message]")!;
  const header = doc.querySelector<HTMLElement>("[data-site-header]");
  let timer: number | undefined;
  let exitTimer: number | undefined;
  let frame = 0;
  let version = 0;
  let current = "";

  function place() {
    // A popover outside a modal is still inert. Keep the live region inside the
    // active dialog, then lift its visual surface into the browser's top layer.
    const parent = doc.querySelector("dialog:modal") ?? doc.body;
    if (toast!.parentElement === parent) return false;
    message.setAttribute("aria-live", "off");
    if (!toast!.hidden) toast!.hidePopover?.();
    parent.append(toast!);
    if (!toast!.hidden) toast!.showPopover?.();
    return true;
  }
  function hide(immediate = false) {
    win.clearTimeout(timer);
    win.clearTimeout(exitTimer);
    win.cancelAnimationFrame(frame);
    current = "";
    version++;
    const finish = () => {
      toast!.hidden = true;
      toast!.hidePopover?.();
      message.textContent = "";
      toast!.classList.remove("is-visible");
    };
    toast!.classList.remove("is-visible");
    if (immediate || win.matchMedia("(prefers-reduced-motion: reduce)").matches) finish();
    else exitTimer = win.setTimeout(finish, 150);
  }
  const observer = new win.MutationObserver((records) => {
    if (toast.hidden || !records.some((record) => record.target instanceof win.HTMLDialogElement))
      return;
    if (place()) message.setAttribute("aria-live", "polite");
  });
  observer.observe(doc.body, { subtree: true, attributes: true, attributeFilter: ["open"] });
  if (header) {
    const measure = () => {
      doc.documentElement.style.setProperty(
        "--site-header-bottom",
        `${header.getBoundingClientRect().bottom}px`,
      );
    };
    new win.ResizeObserver(measure).observe(header, { box: "border-box" });
    measure();
  }
  win.addEventListener("pagehide", () => hide(true));

  return (text: string, kind: ToastKind) => {
    if (!text) return () => {};
    win.clearTimeout(timer);
    win.clearTimeout(exitTimer);
    win.cancelAnimationFrame(frame);
    const repeated = current === `${kind}:${text}` && message.textContent === text;
    current = `${kind}:${text}`;
    const request = ++version;
    place();
    toast.dataset.kind = kind;
    toast.querySelectorAll<HTMLElement>("[data-toast-icon]").forEach((icon) => {
      icon.toggleAttribute("hidden", icon.dataset.toastIcon !== kind);
    });
    if (toast.hidden) {
      toast.hidden = false;
      toast.showPopover?.();
    }
    // Establish the live region before updating it. Repeated clicks only renew
    // the timer, so one result has one announcement and no notification stack.
    frame = win.requestAnimationFrame(() => {
      message.setAttribute("aria-live", "polite");
      if (!repeated) message.textContent = text;
      toast.classList.add("is-visible");
    });
    timer = win.setTimeout(() => hide(), kind === "error" ? 6000 : 3500);
    return () => {
      if (request === version) hide();
    };
  };
}

export function initToasts(doc: Document = document) {
  if (!controllers.has(doc)) controllers.set(doc, createToasts(doc));
}

export function showToast(text: string, kind: ToastKind, source: HTMLElement) {
  const doc = source.ownerDocument;
  initToasts(doc);
  return controllers.get(doc)?.(text, kind) ?? (() => {});
}
