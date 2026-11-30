export function initLoginDialog(closeMenus: () => void, formStyle: string) {
  const signedIn = ".site-header .account-menu [data-account-avatar]";
  const entries = [...document.querySelectorAll<HTMLAnchorElement>("[data-auth-entry]")];
  if (window.parent !== window) {
    if (entries.length) window.parent.postMessage("mochi:auth-return", location.origin);
    return;
  }
  const dialog = document.querySelector<HTMLDialogElement>(".login-dialog");
  if (!entries.length || !dialog || typeof dialog.showModal !== "function") return;
  const body = dialog.querySelector<HTMLElement>(".auth-body")!;
  const heading = dialog.querySelector<HTMLElement>("#auth-heading")!;
  const intro = dialog.querySelector<HTMLElement>(".auth-intro")!;
  const back = dialog.querySelector<HTMLButtonElement>(".auth-back")!;
  const card = dialog.querySelector<HTMLElement>(".auth-card")!;
  const isMobileSheet = () => window.matchMedia("(max-width: 600px)").matches;
  let opener: HTMLElement | undefined;
  let signingOut = false;
  let frame: HTMLIFrameElement | null = null;
  let outgoing: HTMLIFrameElement | null = null;
  let observer: ResizeObserver | undefined;
  let loginUrl: URL;

  // An embedded document cannot inherit the page's CSS custom properties.
  const formTokens = [
    "--color-panel",
    "--color-soft",
    "--color-text",
    "--color-muted",
    "--color-accent-focus",
    "--color-accent-solid-white",
    "--color-on-accent",
    "--color-danger",
    "--color-success",
    "--radius-button",
  ];
  function syncFormTheme() {
    const theme = window.getComputedStyle(document.documentElement);
    for (const element of [frame, outgoing]) {
      const page = element?.contentDocument;
      const wrapper = page?.querySelector<HTMLElement>(".gateway-wrapper");
      if (!page || !wrapper) continue;
      page.documentElement.style.colorScheme = theme.colorScheme;
      for (const token of formTokens) {
        wrapper.style.setProperty(token, theme.getPropertyValue(token));
      }
    }
  }
  const themeObserver = new window.MutationObserver(syncFormTheme);
  let pull: { id: number; x: number; y: number; started: number; offset: number } | undefined;

  function releasePull() {
    const id = pull?.id;
    pull = undefined;
    if (id !== undefined && dialog!.hasPointerCapture(id)) dialog!.releasePointerCapture(id);
    delete dialog!.dataset.dragging;
  }
  function resetPull() {
    releasePull();
    dialog!.style.removeProperty("--auth-pull");
  }
  dialog.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary) {
      resetPull();
      return;
    }
    if (
      event.button !== 0 ||
      !isMobileSheet() ||
      !dialog.classList.contains("has-page") ||
      dialog.classList.contains("is-closing") ||
      !(event.target instanceof Element) ||
      !event.target.closest(".auth-grip, .auth-sheet-heading")
    )
      return;
    pull = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      started: event.timeStamp,
      offset: 0,
    };
  });
  dialog.addEventListener("pointermove", (event) => {
    if (!pull || pull.id !== event.pointerId) return;
    const dy = event.clientY - pull.y;
    if (!dialog.hasAttribute("data-dragging")) {
      if (Math.max(Math.abs(dy), Math.abs(event.clientX - pull.x)) < 8) return;
      if (dy <= Math.abs(event.clientX - pull.x)) {
        resetPull();
        return;
      }
      const transform = window.getComputedStyle(dialog).transform;
      pull.offset = transform === "none" ? 0 : new DOMMatrixReadOnly(transform).m42;
      for (const animation of dialog.getAnimations()) animation.finish();
      dialog.setPointerCapture(event.pointerId);
      dialog.dataset.dragging = "";
    }
    dialog.style.setProperty("--auth-pull", Math.max(0, pull.offset + dy) + "px");
  });
  dialog.addEventListener(
    "touchmove",
    (event) => {
      // Safari can hand a drag from the title back to the long form's scroller.
      if (!pull || !event.cancelable || event.touches.length !== 1) return;
      const { clientX, clientY } = event.touches[0];
      const down = clientY - pull.y;
      if (dialog.hasAttribute("data-dragging") || (down > 0 && down >= Math.abs(clientX - pull.x)))
        event.preventDefault();
    },
    { passive: false },
  );
  dialog.addEventListener("pointerup", (event) => {
    if (!pull || pull.id !== event.pointerId) return;
    const distance = event.clientY - pull.y;
    const elapsed = Math.max(1, event.timeStamp - pull.started);
    const dismiss =
      dialog.hasAttribute("data-dragging") &&
      (distance > Math.min(120, dialog.offsetHeight * 0.3) ||
        (distance > 40 && distance / elapsed > 0.65));
    if (dismiss) close();
    else resetPull();
  });
  dialog.addEventListener("lostpointercapture", (event) => {
    if (event.target === dialog && pull?.id === event.pointerId) resetPull();
  });
  dialog.addEventListener("pointercancel", (event) => {
    if (pull?.id === event.pointerId) resetPull();
  });
  function resizeForm() {
    if (pull && !isMobileSheet()) resetPull();
    syncFormTheme();
  }

  function hideForm() {
    body.classList.remove("is-ready");
    body.setAttribute("aria-busy", "true");
  }

  function close() {
    if (!dialog!.open || dialog!.classList.contains("is-closing")) return;
    releasePull();
    if (outgoing) {
      const pending = frame;
      frame = outgoing;
      outgoing = null;
      pending?.remove();
    }
    if (!dialog!.classList.contains("has-page")) {
      dialog!.close();
      return;
    }
    dialog!.classList.add("is-closing");
    const animations = dialog!.getAnimations();
    if (!animations.length) dialog!.close();
    else void Promise.allSettled(animations.map((a) => a.finished)).then(() => dialog!.close());
  }

  function loadForm(url: string) {
    if (outgoing) return;
    outgoing = frame;
    if (outgoing) outgoing.inert = true;
    const next = document.createElement("iframe");
    next.title = heading.textContent ?? "";
    next.inert = true;
    next.dataset.pending = "";
    next.addEventListener("load", () => {
      if (frame === next) showPage(next);
    });
    next.src = url;
    frame = next;
    body.setAttribute("aria-busy", "true");
    body.append(next);
  }

  function showPage(loadedFrame: HTMLIFrameElement) {
    observer?.disconnect();
    const page = frame?.contentDocument;
    if (!dialog!.open || !frame || page?.URL === "about:blank") return;
    if (!outgoing) hideForm();
    // Browsers expose no document when a frame policy blocks embedding.
    if (!page) {
      location.assign(loadedFrame.src);
      return;
    }
    if (
      signingOut &&
      page.location.pathname === "/login" &&
      new URL(page.URL).searchParams.has("logout")
    ) {
      location.reload();
      return;
    }
    const wrapper = page.querySelector<HTMLElement>(".gateway-wrapper");
    if (!wrapper) {
      if (!page.querySelector("[data-auth-entry]")) location.assign(loadedFrame.src);
      return;
    }
    const isLogin = page.location.pathname === loginUrl.pathname;
    const nativeHeading = wrapper.querySelector<HTMLElement>(".form-title");
    const title =
      nativeHeading?.textContent.trim() ||
      (isLogin ? dialog!.dataset.loginLabel! : page.title.split(" - ")[0]);
    for (const password of wrapper.querySelectorAll<HTMLInputElement>(
      '#signup-form input[type="password"]',
    )) {
      password.autocomplete = "new-password";
    }
    page.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !event.defaultPrevented && !event.isComposing) {
        event.preventDefault();
        close();
      }
    });
    // External identity providers control their own embedding policy.
    wrapper.querySelectorAll<HTMLFormElement>("form.social-auth-provider-form").forEach((form) => {
      form.target = "_top";
    });
    wrapper.querySelectorAll<HTMLAnchorElement>("a[href]").forEach((anchor) => {
      // Halo's logout cancellation uses browser history. The dialog owns this visit.
      if (signingOut && anchor.getAttribute("href") === "javascript:history.back()") {
        anchor.addEventListener("click", (event) => {
          event.preventDefault();
          close();
        });
      }
      if (anchor.matches("a.form-item-extra-link[tabindex='-1']"))
        anchor.removeAttribute("tabindex");
      if (anchor.origin === location.origin && anchor.pathname === loginUrl.pathname) {
        const next = new URL(anchor.href);
        next.searchParams.set("redirect_uri", loginUrl.searchParams.get("redirect_uri")!);
        anchor.href = next.href;
      }
      if (
        anchor.origin === location.origin &&
        (!anchor.target || anchor.target === "_self") &&
        (anchor.pathname === loginUrl.pathname ||
          anchor.pathname === "/signup" ||
          anchor.pathname.startsWith("/password-reset/"))
      ) {
        anchor.addEventListener("click", (event) => {
          if (
            event.defaultPrevented ||
            event.button ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
          )
            return;
          event.preventDefault();
          loadForm(anchor.href);
        });
      }
    });
    const fit = () => {
      if (frame?.contentDocument !== page) return;
      body.style.setProperty(
        "--auth-height",
        Math.ceil(wrapper.getBoundingClientRect().height) + "px",
      );
    };
    const sheet = page.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = formStyle;
    const ready = () => {
      if (!frame || frame.contentDocument !== page || !dialog!.open) return;
      syncFormTheme();
      if (nativeHeading) nativeHeading.hidden = true;
      heading.textContent = frame.title = title;
      let description = "";
      if (isLogin) description = dialog!.dataset.loginIntro!;
      else if (page.location.pathname === "/signup") description = dialog!.dataset.signupIntro!;
      else if (
        page.location.pathname === "/password-reset/email" &&
        wrapper.querySelector('input[type="email"]')
      )
        description = dialog!.dataset.resetIntro!;
      intro.textContent = description;
      intro.hidden = !description;
      back.hidden =
        !page.location.pathname.startsWith("/password-reset/") ||
        !!wrapper.querySelector('a[href="/login"]');
      if (outgoing) {
        outgoing.remove();
        outgoing = null;
        heading.focus({ preventScroll: true });
      }
      frame.inert = false;
      delete frame.dataset.pending;
      card.scrollTop = 0;
      fit();
      observer = new ResizeObserver(fit);
      observer.observe(wrapper);
      body.classList.add("is-ready");
      body.setAttribute("aria-busy", "false");
      dialog!.classList.add("has-page");
    };
    sheet.onload = ready;
    sheet.onerror = () => {
      if (dialog!.open && frame?.contentDocument === page) location.assign(page.URL);
    };
    page.head.append(sheet);
    page.defaultView?.addEventListener(
      "pagehide",
      () => {
        if (frame === loadedFrame) hideForm();
      },
      { once: true },
    );
  }

  const openFromEntry = (event: MouseEvent) => {
    if (
      event.defaultPrevented ||
      event.button ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey ||
      location.pathname.startsWith("//")
    )
      return;
    event.preventDefault();
    if (dialog.open) return;
    const entry = event.currentTarget as HTMLAnchorElement;
    opener = entry.closest("details")?.querySelector("summary") ?? entry;
    signingOut = entry.pathname === "/logout";
    const returnTo = location.pathname + location.search + location.hash;
    const entryUrl = new URL(entry.href);
    entryUrl.searchParams.set("redirect_uri", returnTo);
    loginUrl = new URL(dialog.dataset.loginUrl!, location.href);
    loginUrl.searchParams.set("redirect_uri", returnTo);
    heading.textContent = signingOut ? dialog.dataset.logoutLabel! : dialog.dataset.loginLabel!;
    intro.textContent = dialog.dataset.loginIntro!;
    intro.hidden = signingOut;
    back.hidden = true;
    hideForm();
    closeMenus();
    dialog.showModal();
    // Chromium can still select the first button when the dialog itself has autofocus.
    dialog.focus({ preventScroll: true });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-color-scheme", "data-accent-preset", "style"],
    });
    window.addEventListener("resize", resizeForm);
    loadForm(entryUrl.href);
  };
  entries.forEach((entry) => {
    entry.setAttribute("aria-haspopup", "dialog");
    entry.addEventListener("click", openFromEntry);
  });
  window.addEventListener("message", (event) => {
    if (
      !dialog.open ||
      !frame ||
      event.source !== frame.contentWindow ||
      event.origin !== location.origin ||
      event.data !== "mochi:auth-return"
    )
      return;
    const page = frame.contentDocument;
    if (!page) return;
    if (
      signingOut
        ? page.querySelector('.site-header a[data-auth-entry][href="/login"]')
        : page.location.pathname === location.pathname &&
          page.location.search === location.search &&
          page.querySelector(signedIn)
    )
      location.reload();
  });
  back.addEventListener("click", () => {
    loadForm(loginUrl.href);
  });
  dialog.querySelector(".auth-close")!.addEventListener("click", close);
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (
      event.clientX < r.left ||
      event.clientX > r.right ||
      event.clientY < r.top ||
      event.clientY > r.bottom
    )
      close();
  });
  dialog.addEventListener("close", () => {
    resetPull();
    themeObserver.disconnect();
    window.removeEventListener("resize", resizeForm);
    observer?.disconnect();
    frame?.remove();
    frame = null;
    outgoing?.remove();
    outgoing = null;
    body.classList.remove("is-ready");
    body.style.removeProperty("--auth-height");
    dialog.classList.remove("is-closing", "has-page");
    const trigger = opener?.getClientRects().length
      ? opener
      : document.querySelector<HTMLElement>(".site-header [data-open-menu]");
    trigger?.focus({ preventScroll: true });
  });
}
