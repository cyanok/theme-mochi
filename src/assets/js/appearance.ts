import type { PlaySound } from "./sound";

export function initAppearance(playSound: PlaySound) {
  const root = document.documentElement;
  const schemeButtons = document.querySelectorAll<HTMLButtonElement>("[data-scheme-toggle]");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let transition: ViewTransition | undefined;
  let revision = 0;
  let desiredScheme = root.dataset.colorScheme ?? "light";
  let explicitScheme: string | null = null;
  try {
    explicitScheme = localStorage.getItem("mochi.color-scheme");
  } catch {
    /* 本页仍可切换。 */
  }
  function setScheme(scheme: string) {
    desiredScheme = scheme;
    root.dataset.colorScheme = scheme;
    root.dataset.schemeChoice = explicitScheme ?? "default";
    schemeButtons.forEach((button) => {
      const label = scheme === "dark" ? button.dataset.lightLabel : button.dataset.darkLabel;
      if (label) {
        button.setAttribute("aria-label", label);
        button.title = label;
      }
    });
  }
  setScheme(root.dataset.colorScheme ?? "light");
  function cancelTransition() {
    revision++;
    if (transition) {
      transition.skipTransition();
      transition = undefined;
      root.classList.remove("scheme-transition");
    }
  }
  function fallbackScheme() {
    if (root.dataset.defaultScheme === "system")
      return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    return root.dataset.defaultScheme ?? "light";
  }
  function selectScheme(choice: string, event?: MouseEvent, source?: HTMLElement) {
    if (!["light", "dark", "default"].includes(choice)) return;
    const scheme = choice === "default" ? fallbackScheme() : choice;
    explicitScheme = choice === "default" ? null : choice;
    root.dataset.schemeChoice = choice;
    try {
      if (explicitScheme) localStorage.setItem("mochi.color-scheme", explicitScheme);
      else localStorage.removeItem("mochi.color-scheme");
    } catch {
      /* The current document still honors the choice. */
    }
    if (desiredScheme === scheme) return;
    cancelTransition();
    const version = revision;
    desiredScheme = scheme;
    const update = () => {
      if (version !== revision) return;
      const changed = root.dataset.colorScheme !== scheme;
      setScheme(scheme);
      if (changed) playSound(scheme === "dark" ? "lightoff" : "lighton");
    };
    if (!document.startViewTransition || reducedMotion.matches || root.dataset.motion === "reduced")
      update();
    else {
      const control =
        source ??
        (event?.currentTarget instanceof HTMLElement
          ? event.currentTarget
          : document.activeElement);
      const rect = control instanceof HTMLElement ? control.getBoundingClientRect() : null;
      const focusX = rect ? rect.left + rect.width / 2 : -1;
      const focusY = rect ? rect.top + rect.height / 2 : -1;
      const visibleFocus =
        rect?.width &&
        rect.height &&
        focusX >= 0 &&
        focusX <= innerWidth &&
        focusY >= 0 &&
        focusY <= innerHeight;
      const x = event?.detail ? event.clientX : visibleFocus ? focusX : innerWidth / 2;
      const y = event?.detail ? event.clientY : visibleFocus ? focusY : innerHeight / 2;
      const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      root.classList.add("scheme-transition");
      const current = document.startViewTransition(update);
      transition = current;
      void current.ready
        .then(() => {
          if (transition !== current) return;
          root.animate(
            { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
            {
              duration: 400,
              easing: "cubic-bezier(0.22, 1, 0.36, 1)",
              pseudoElement: "::view-transition-new(root)",
            },
          );
        })
        .catch(() => {}); // A skipped transition still applies its guarded DOM update.
      const finish = () => {
        if (transition !== current) return;
        transition = undefined;
        root.classList.remove("scheme-transition");
      };
      void current.finished.then(finish, finish);
    }
  }
  function toggleScheme(event?: MouseEvent) {
    selectScheme(desiredScheme === "dark" ? "light" : "dark", event);
  }
  document.addEventListener("mochi:scheme-select", (event) => {
    const { choice, button, event: activation } = (event as CustomEvent).detail;
    selectScheme(choice, activation, button);
  });
  schemeButtons.forEach((button) => button.addEventListener("click", toggleScheme));
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (event) => {
    if (
      explicitScheme !== "light" &&
      explicitScheme !== "dark" &&
      root.dataset.defaultScheme === "system"
    ) {
      cancelTransition();
      setScheme(event.matches ? "dark" : "light");
    }
  });
  window.addEventListener("storage", (event) => {
    if (event.key !== "mochi.color-scheme") return;
    cancelTransition();
    explicitScheme = event.newValue;
    setScheme(
      explicitScheme === "dark" || explicitScheme === "light" ? explicitScheme : fallbackScheme(),
    );
  });
  reducedMotion.addEventListener("change", () => {
    if (!reducedMotion.matches) return;
    cancelTransition();
    setScheme(desiredScheme);
  });
  return { toggleScheme };
}
