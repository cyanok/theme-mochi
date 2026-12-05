import { createSoundPlayer } from "./sound";

export function initAccentPicker(picker: HTMLElement, signal?: AbortSignal) {
  const toggle = picker.querySelector<HTMLButtonElement>(".home-palette-toggle")!;
  const panel = picker.querySelector<HTMLElement>(".home-palette-panel")!;
  const choices = picker.querySelectorAll<HTMLInputElement>('input[name="home-accent"]');
  const root = document.documentElement;
  function setOpen(open: boolean) {
    panel.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
  }
  toggle.addEventListener("click", () => setOpen(!!panel.hidden));
  function sync() {
    const selected = root.dataset.accentChoice ?? "default";
    choices.forEach((choice) => {
      choice.checked = choice.value === selected;
    });
  }
  sync();
  picker.addEventListener("change", (event) => {
    if (!(event.target instanceof HTMLInputElement) || !event.target.checked) return;
    const before = root.dataset.accentChoice;
    document.dispatchEvent(new CustomEvent("mochi:accent-change", { detail: event.target.value }));
    if (event.isTrusted && root.dataset.accentChoice !== before) createSoundPlayer()("click");
  });
  document.addEventListener("mochi:accent-updated", sync, { signal });
  document.addEventListener(
    "click",
    (event) => {
      if (event.target instanceof Node && !picker.contains(event.target)) setOpen(false);
    },
    { signal },
  );
  picker.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !panel.hidden) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      toggle.focus({ preventScroll: true });
    }
  });
  picker.addEventListener("focusout", (event) => {
    if (event.relatedTarget instanceof Node && !picker.contains(event.relatedTarget))
      setOpen(false);
  });
  window.addEventListener(
    "pagehide",
    () => {
      setOpen(false);
    },
    { signal },
  );
}
