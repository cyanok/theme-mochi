import { mountSheetScrollbar } from "./sheet-scrollbar";
import type { PlaySound } from "./sound";

type Position = { height: number; offset: number; shade: number };
type Stop = "compact" | "expanded";

// One pointer stream owns vertical touch movement so a gesture can cross the
// sheet/list boundary without losing the pointer to the browser's native pan.
export function initReadingDrawer(
  dialog: HTMLDialogElement,
  tools: HTMLElement,
  panels: HTMLElement,
  reducedMotion: MediaQueryList,
  playSound: PlaySound,
  revealCurrent: () => void,
  showAllHeadings: (show: boolean) => void,
  signal?: AbortSignal,
) {
  const root = document.documentElement;
  const desktop = matchMedia("(min-width: 1024px)");
  const heading = dialog.querySelector<HTMLElement>("[data-reading-drag]")!;
  const toggle = dialog.querySelector<HTMLButtonElement>("[data-reading-expand]")!;
  const closer = dialog.querySelector<HTMLButtonElement>("[data-close-dialog]")!;
  mountSheetScrollbar(panels, signal);
  signal?.addEventListener("abort", () => close(false, true), { once: true });
  let origin: { placeholder: Comment; trigger: HTMLElement } | null = null;
  let afterClosing: (() => void) | undefined;
  let sheet = false;
  let compact = 0;
  let maximum = 0;
  let compactContentHeight = 0;
  let allHeadings = false;
  let stop: Stop = "compact";
  let position: Position = { height: 0, offset: 0, shade: 0 };
  let frame = 0;
  let coastFrame = 0;
  let closing = false;
  let suppressClick = false;
  let drag: {
    id: number;
    x: number;
    y: number;
    lastY: number;
    time: number;
    velocity: number;
    moved: boolean;
    list: boolean;
    panelTravel: number;
    scrolling: boolean;
    startStop: Stop;
  } | null = null;

  function paint(next: Position) {
    position = next;
    dialog.style.height = `${next.height}px`;
    dialog.style.transform = sheet
      ? `translateY(${next.offset}px)`
      : `translateX(${next.offset}px)`;
    dialog.style.setProperty("--reading-shade", String(next.shade));
  }
  function cancelAnimation() {
    if (dialog.hasAttribute("data-entering")) {
      const transform = getComputedStyle(dialog).transform;
      delete dialog.dataset.entering;
      // Hand the currently visible position to a drag or an early close.
      if (transform && transform !== "none") {
        const offset = Math.max(0, new DOMMatrixReadOnly(transform).m42);
        paint({ ...position, offset });
      }
    }
    cancelAnimationFrame(frame);
    cancelAnimationFrame(coastFrame);
    frame = 0;
    coastFrame = 0;
  }
  function animate(next: Position, duration: number, done?: () => void) {
    cancelAnimation();
    if (reducedMotion.matches || root.dataset.motion === "reduced") {
      paint(next);
      done?.();
      return;
    }
    const from = { ...position };
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - progress) ** 3;
      paint({
        height: from.height + (next.height - from.height) * eased,
        offset: from.offset + (next.offset - from.offset) * eased,
        shade: from.shade + (next.shade - from.shade) * eased,
      });
      if (progress < 1) frame = requestAnimationFrame(tick);
      else {
        frame = 0;
        done?.();
      }
    };
    frame = requestAnimationFrame(tick);
  }
  function updateToggle() {
    toggle.hidden = !sheet;
    toggle.setAttribute("aria-disabled", String(maximum - compact < 1));
    toggle.tabIndex = maximum - compact < 1 ? -1 : 0;
    toggle.setAttribute("aria-expanded", String(stop === "expanded"));
    toggle.setAttribute(
      "aria-label",
      (stop === "expanded" ? toggle.dataset.collapseLabel : toggle.dataset.expandLabel) ?? "",
    );
  }
  function viewportBounds() {
    const viewport = window.visualViewport;
    // Pinch zoom keeps the layout viewport; keyboard/browser chrome resizing at
    // scale 1 uses the actually available visual viewport.
    const height = viewport?.scale === 1 ? viewport.height : window.innerHeight;
    const bottom = viewport?.scale === 1 ? window.innerHeight - viewport.offsetTop - height : 0;
    return { width: window.innerWidth, height, bottom: Math.max(0, bottom) };
  }
  let measured = viewportBounds();
  function displayAllHeadings(show: boolean) {
    if (allHeadings === show) return false;
    allHeadings = show;
    dialog.toggleAttribute("data-expanded", show);
    showAllHeadings(show);
    return true;
  }
  function measure() {
    measured = viewportBounds();
    const { width, height, bottom } = measured;
    sheet = width < 640 || height <= 500;
    dialog.dataset.presentation = sheet ? "sheet" : "card";
    dialog.style.setProperty("--reading-viewport", `${height}px`);
    dialog.style.setProperty("--reading-bottom", `${bottom}px`);
    dialog.style.height = `${height}px`;
    maximum = dialog.getBoundingClientRect().height;
    const style = getComputedStyle(dialog);
    const chrome =
      heading.offsetHeight +
      parseFloat(style.paddingBottom) +
      parseFloat(style.borderTopWidth) +
      parseFloat(style.borderBottomWidth);
    if (!allHeadings)
      compactContentHeight = panels.firstElementChild!.getBoundingClientRect().height;
    const natural = chrome + compactContentHeight;
    compact = sheet
      ? Math.min(
          natural,
          maximum,
          height <= 500 ? Math.max(height * 0.75, chrome + 176) : height * 0.5,
        )
      : maximum;
    if (
      !sheet ||
      (!allHeadings && natural <= compact && !panels.querySelector(".toc-children[hidden]"))
    )
      maximum = compact;
    updateToggle();
  }
  function settle(next: Stop, immediate = false) {
    stop = next;
    const changed = displayAllHeadings(sheet && next === "expanded");
    if (changed && sheet && next === "compact") {
      measure();
      paint(position);
    }
    updateToggle();
    const target = { height: next === "expanded" ? maximum : compact, offset: 0, shade: 1 };
    if (immediate) {
      cancelAnimation();
      paint(target);
    } else animate(target, 260);
  }
  function releasePointer() {
    const previous = drag;
    drag = null;
    delete dialog.dataset.dragging;
    if (previous && dialog.hasPointerCapture(previous.id))
      dialog.releasePointerCapture(previous.id);
    return previous;
  }
  function finishClose() {
    cancelAnimation();
    releasePointer();
    const previous = origin;
    origin = null;
    closing = false;
    if (dialog.open) dialog.close();
    displayAllHeadings(false);
    previous?.placeholder.replaceWith(tools);
    root.classList.remove("drawer-open");
    dialog.style.removeProperty("height");
    dialog.style.removeProperty("transform");
    dialog.style.removeProperty("--reading-shade");
    if (!desktop.matches) previous?.trigger.focus({ preventScroll: true });
    revealCurrent();
    const action = afterClosing;
    afterClosing = undefined;
    action?.();
  }
  function close(sound = true, immediate = false) {
    if (!origin) return;
    if (immediate) {
      finishClose();
      return;
    }
    if (closing) return;
    closing = true;
    releasePointer();
    if (sound) playSound("close");
    const offset = sheet ? position.height : dialog.getBoundingClientRect().width + 32;
    animate({ ...position, offset, shade: 0 }, 200, finishClose);
  }
  function open(trigger: HTMLElement) {
    if (desktop.matches || (origin && !closing)) return;
    if (origin) {
      closing = false;
      afterClosing = undefined;
      settle(stop);
      return;
    }
    const placeholder = document.createComment("Mochi drawer origin");
    tools.before(placeholder);
    origin = { placeholder, trigger };
    dialog.querySelector("[data-reading-slot]")!.append(tools);
    root.classList.add("drawer-open");
    dialog.showModal();
    dialog.focus({ preventScroll: true });
    stop = "compact";
    measure();
    updateToggle();
    panels.scrollTop = 0;
    paint({
      height: compact,
      offset: sheet ? 0 : dialog.getBoundingClientRect().width + 32,
      shade: sheet ? 1 : 0,
    });
    revealCurrent();
    if (sheet) {
      cancelAnimation();
      if (!reducedMotion.matches && root.dataset.motion !== "reduced") dialog.dataset.entering = "";
    } else animate({ height: compact, offset: 0, shade: 1 }, 260);
    playSound("open");
  }
  function afterClose(action: () => void) {
    if (!origin) action();
    else {
      // The last explicit destination wins, without stacking close listeners.
      afterClosing = action;
      close(false);
    }
  }
  dialog.addEventListener("animationend", (event) => {
    if (event.target === dialog && event.animationName === "sheet-rise" && !event.pseudoElement)
      delete dialog.dataset.entering;
  });
  function refreshContent() {
    if (!origin || closing || drag) return;
    measure();
    paint(position);
    settle(stop);
  }

  dialog.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary) {
      if (drag) settle(releasePointer()!.startStop);
      return;
    }
    suppressClick = false;
    if (!sheet || closing || event.button !== 0 || !(event.target instanceof Element)) return;
    const list = panels.contains(event.target);
    if ((!list && !heading.contains(event.target)) || event.target.closest("[data-close-dialog]"))
      return;
    if (list && event.pointerType === "mouse") return;
    cancelAnimation();
    drag = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      lastY: event.clientY,
      time: event.timeStamp,
      velocity: 0,
      moved: false,
      list,
      panelTravel: 0,
      scrolling: false,
      startStop: stop,
    };
  });
  dialog.addEventListener("pointermove", (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    if (!drag.moved) {
      if (Math.abs(event.clientY - drag.y) < 8) return;
      if (Math.abs(event.clientX - drag.x) > Math.abs(event.clientY - drag.y)) {
        settle(releasePointer()!.startStop);
        return;
      }
      drag.moved = true;
      suppressClick = true;
      dialog.setPointerCapture(event.pointerId);
      dialog.dataset.dragging = "";
    }
    event.preventDefault();
    let delta = event.clientY - drag.lastY;
    const elapsed = event.timeStamp - drag.time;
    drag.velocity = elapsed > 0 && elapsed < 100 ? delta / elapsed : 0;
    drag.lastY = event.clientY;
    drag.time = event.timeStamp;
    const before = position.height - position.offset;
    drag.scrolling = false;
    if (delta > 0 && drag.list && panels.scrollTop > 0) {
      const consumed = Math.min(delta, panels.scrollTop);
      panels.scrollTop -= consumed;
      delta -= consumed;
      drag.scrolling = consumed > 0;
    }
    const visible = Math.max(0, Math.min(maximum, before - delta));
    const consumed = before - visible;
    drag.panelTravel += consumed;
    delta -= consumed;
    if (visible !== before)
      paint({
        height: Math.max(compact, visible),
        offset: Math.max(0, compact - visible),
        shade: Math.min(1, visible / compact),
      });
    if (delta <= 0 && visible === maximum && maximum > compact) displayAllHeadings(true);
    if (delta < 0 && drag.list) {
      const previous = panels.scrollTop;
      panels.scrollTop -= delta;
      drag.scrolling = panels.scrollTop !== previous;
    }
  });
  dialog.addEventListener(
    "touchmove",
    (event) => {
      // On touch browsers, prevent the competing native pan only after a vertical drag.
      if (!drag || !event.cancelable || event.touches.length !== 1) return;
      const { clientX, clientY } = event.touches[0];
      const vertical = Math.abs(clientY - drag.y);
      if (drag.moved || (vertical >= 8 && vertical >= Math.abs(clientX - drag.x)))
        event.preventDefault();
    },
    { passive: false },
  );
  function coast(velocity: number) {
    if (reducedMotion.matches || root.dataset.motion === "reduced" || Math.abs(velocity) < 0.1)
      return;
    let time = performance.now();
    const tick = (now: number) => {
      const elapsed = Math.min(32, now - time);
      time = now;
      const previous = panels.scrollTop;
      panels.scrollTop -= velocity * elapsed;
      velocity *= Math.exp(-elapsed / 180);
      // Momentum never moves the sheet or dismisses it at the list boundary.
      if (Math.abs(velocity) > 0.03 && panels.scrollTop !== previous)
        coastFrame = requestAnimationFrame(tick);
      else coastFrame = 0;
    };
    coastFrame = requestAnimationFrame(tick);
  }
  function endDrag(event: PointerEvent, cancelled = false) {
    if (!drag || drag.id !== event.pointerId) return;
    const previous = releasePointer()!;
    if (cancelled || !previous.moved) {
      settle(previous.startStop);
      return;
    }
    const velocity = event.timeStamp - previous.time < 100 ? previous.velocity : 0;
    const travel = previous.panelTravel;
    const visible = position.height - position.offset;
    if (previous.scrolling && position.height === maximum && position.offset === 0) {
      stop = "expanded";
      displayAllHeadings(true);
      updateToggle();
      coast(velocity);
      return;
    }
    const flingDown = velocity > 1.1 && travel > 64 && !previous.scrolling;
    const dismissCompact =
      previous.startStop === "compact" &&
      (position.offset > Math.min(120, compact * 0.3) || (velocity > 0.65 && travel > 40));
    if (flingDown || dismissCompact) close();
    else if (previous.startStop === "expanded")
      settle(travel > 48 || visible < (compact + maximum) / 2 ? "compact" : "expanded");
    else settle(travel < -48 || (velocity < -0.65 && travel < -24) ? "expanded" : "compact");
  }
  dialog.addEventListener("pointerup", (event) => endDrag(event));
  dialog.addEventListener("pointercancel", (event) => endDrag(event, true));
  dialog.addEventListener("lostpointercapture", (event) => {
    // Taking capture from the touched child bubbles its loss through the dialog.
    if (event.target === dialog) endDrag(event, true);
  });
  dialog.addEventListener(
    "click",
    (event) => {
      if (suppressClick && event.detail !== 0) {
        event.preventDefault();
        event.stopImmediatePropagation();
        suppressClick = false;
      }
    },
    true,
  );
  panels.addEventListener(
    "wheel",
    (event) => {
      cancelAnimationFrame(coastFrame);
      if (
        sheet &&
        !closing &&
        dialog.open &&
        stop === "compact" &&
        maximum > compact &&
        event.deltaY > 0
      ) {
        event.preventDefault();
        settle("expanded");
      }
    },
    { passive: false },
  );
  toggle.addEventListener("click", () => {
    if (!closing && maximum > compact) settle(stop === "expanded" ? "compact" : "expanded");
  });
  closer.addEventListener("click", () => close());
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener("close", () => {
    if (origin && !dialog.open) finishClose();
  });
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog || suppressClick) return;
    const rect = dialog.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    )
      close();
  });
  dialog.addEventListener("keydown", (event) => {
    if (event.key !== "Tab") return;
    const focusable = [
      ...dialog.querySelectorAll<HTMLElement>("a[href],button:not([disabled]),[tabindex]"),
    ].filter((element) => element.tabIndex >= 0 && element.getClientRects().length > 0);
    const first = focusable[0];
    const last = focusable.at(-1);
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  });
  function resize(event?: Event) {
    if (!origin) {
      revealCurrent();
      return;
    }
    if (desktop.matches || closing) {
      close(false, true);
      return;
    }
    // WebKit can report a visual viewport resize when showModal locks scrolling
    // even though its bounds did not change. Keep the in-flight entrance.
    if (event?.type === "resize") {
      const { width, height, bottom } = viewportBounds();
      if (width === measured.width && height === measured.height && bottom === measured.bottom)
        return;
    }
    cancelAnimation();
    releasePointer();
    const handleFocused = document.activeElement === toggle;
    measure();
    settle(sheet ? stop : "compact", true);
    if (handleFocused && !sheet) closer.focus({ preventScroll: true });
    revealCurrent();
  }
  desktop.addEventListener("change", resize, { signal });
  window.addEventListener("resize", resize, { signal });
  window.visualViewport?.addEventListener("resize", resize, { signal });
  reducedMotion.addEventListener(
    "change",
    () => {
      if (origin && reducedMotion.matches) resize();
    },
    { signal },
  );
  document
    .querySelectorAll<HTMLElement>("[data-open-reading]")
    .forEach((button) => button.addEventListener("click", () => open(button)));
  return { afterClose, refreshContent };
}
