// Both Vite entries share the lifetime of the currently rendered content.
type PageMount = (signal: AbortSignal) => void;
const mounts: PageMount[] = [];
let page = new AbortController();

export function onPageMount(mount: PageMount) {
  mounts.push(mount);
  mount(page.signal);
}

export function restorePageFocus(target?: HTMLElement | null) {
  if (!target) return;
  target.setAttribute("data-reading-return-focus", "");
  target.focus({ preventScroll: true });
}

export function unmountPage() {
  page.abort();
}

export function mountPage() {
  page = new AbortController();
  for (const mount of mounts) mount(page.signal);
}
