import { onPageMount } from "./page-lifecycle";
import { soundConfirmation } from "./sound";
import { showToast } from "./toast";

/** Links 2.5 returns a native redirect, including field/message for rejected forms. */
export function applicationResult(url: URL) {
  const result = url.searchParams.get("applied");
  const field = url.searchParams.get("field");
  const message = url.searchParams.get("message");
  if (result === "success") return { state: "success", field: null, message: null };
  if (result === "disabled") return { state: "closed", field: null, message: null };
  if (result !== "error") return null;
  const state =
    field === "captchaCode"
      ? "captchaError"
      : message === "提交过于频繁，请稍后再试"
        ? "rateLimit"
        : message === "待审核申请数量已达上限，请稍后再试"
          ? "capacity"
          : "error";
  return { state, field, message };
}

onPageMount((signal) => {
  const page = document.querySelector<HTMLElement>(".links-page");
  if (!page) return;
  const region = page.querySelector<HTMLElement>("[data-link-application]");
  const form = region?.querySelector<HTMLFormElement>("[data-link-form]");
  const status = region?.querySelector<HTMLElement>("[data-form-status]");
  const dialog = page.querySelector<HTMLDialogElement>("#link-application-dialog");
  const panel = page.querySelector<HTMLElement>("[data-link-panel]");
  const trigger = page.querySelector<HTMLButtonElement>("[data-open-link-application]");
  const initial = applicationResult(new URL(location.href));
  let copyRequest = 0;
  let copyResetTimer: number | undefined;
  let dismissResult: (() => void) | undefined;
  signal.addEventListener(
    "abort",
    () => {
      window.clearTimeout(copyResetTimer);
      dismissResult?.();
      if (dialog?.open) dialog.close();
      document.documentElement.classList.remove("link-dialog-open");
      const toast = dialog?.querySelector("[data-toast]");
      if (toast) document.body.append(toast);
    },
    { once: true },
  );
  function openApplication() {
    if (!dialog || !panel || dialog.open) return;
    copyRequest++;
    dialog.showModal();
    dialog.focus({ preventScroll: true });
    document.documentElement.classList.add("link-dialog-open");
  }
  if (dialog && panel && (trigger || initial)) {
    dialog.append(panel);
    if (trigger) {
      trigger.hidden = false;
      const footer = document.querySelector(".footer-base");
      if (footer) {
        const credits = footer.querySelector(".content-container") ?? footer;
        let footerStart = 0;
        let viewportHeight = 0;
        let avoidFooter = false;
        const updateApplicationOffset = () => {
          if (!avoidFooter) return;
          const visibleFooter = Math.max(0, viewportHeight + window.scrollY - footerStart);
          trigger.style.setProperty("--link-apply-footer-space", `${visibleFooter}px`);
        };
        const updateApplicationAccess = () => {
          // If the footer already reaches the first viewport, scrolling cannot reveal the trigger.
          footerStart = footer.getBoundingClientRect().top + window.scrollY;
          viewportHeight = document.documentElement.clientHeight;
          const keepAvailable = footerStart <= viewportHeight;
          trigger.toggleAttribute("data-footer-in-first-viewport", keepAvailable);
          avoidFooter = false;
          if (keepAvailable) {
            const button = trigger.getBoundingClientRect();
            const content = credits.getBoundingClientRect();
            avoidFooter = button.left < content.right && button.right > content.left;
          }
          if (avoidFooter) updateApplicationOffset();
          else trigger.style.removeProperty("--link-apply-footer-space");
        };
        updateApplicationAccess();
        window.addEventListener("resize", updateApplicationAccess, { signal });
        window.addEventListener("scroll", updateApplicationOffset, { passive: true, signal });
        const resize = new ResizeObserver(updateApplicationAccess);
        resize.observe(document.body);
        resize.observe(footer);
        signal.addEventListener("abort", () => resize.disconnect(), { once: true });
      }
    }
    trigger?.addEventListener("click", openApplication, { signal });
    dialog.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Tab") return;
        const focusable = [
          ...dialog.querySelectorAll<HTMLElement>(
            "button:not([disabled]),input:not([disabled]),textarea:not([disabled]),[tabindex]",
          ),
        ].filter((element) => element.tabIndex >= 0 && element.getClientRects().length > 0);
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        if (event.shiftKey && (active === first || active === dialog)) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first?.focus();
        }
      },
      { signal },
    );
    dialog.querySelectorAll("[data-close-link-application]").forEach((button) => {
      button.addEventListener("click", () => dialog.close(), { signal });
    });
    dialog.addEventListener(
      "close",
      () => {
        document.documentElement.classList.remove("link-dialog-open");
        trigger?.focus({ preventScroll: true });
      },
      { signal },
    );
    // A click inside the panel, including padding, must not dismiss the form.
    dialog.addEventListener(
      "click",
      (event) => {
        if (event.target !== dialog) return;
        const bounds = dialog.getBoundingClientRect();
        if (
          event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom
        )
          dialog.close();
      },
      { signal },
    );
  }

  const siteInfo = panel?.querySelector<HTMLElement>("[data-link-site-info]");
  const siteLogo = siteInfo?.querySelector<HTMLElement>("[data-site-logo]");
  if (siteLogo?.textContent) {
    siteLogo.textContent = new URL(siteLogo.textContent, location.origin).href;
  }
  const copy = panel?.querySelector<HTMLButtonElement>("[data-copy-link-info]");
  const copyStatus = panel?.querySelector<HTMLElement>("[data-copy-status]");
  const copyLabel = copy?.querySelector<HTMLElement>("[data-copy-label]");
  const copyIdleLabel = copyLabel?.textContent ?? "";
  function setCopied(copied: boolean) {
    if (!copy || !copyLabel) return;
    copyLabel.textContent = copied ? (copy.dataset.copied ?? "") : copyIdleLabel;
    copy.querySelector("[data-copy-icon]")?.toggleAttribute("hidden", copied);
    copy.querySelector("[data-copy-success-icon]")?.toggleAttribute("hidden", !copied);
  }
  copy?.addEventListener(
    "click",
    async (event) => {
      if (!siteInfo || !copyStatus) return;
      const request = ++copyRequest;
      const confirm = soundConfirmation(event);
      const text = [...siteInfo.querySelectorAll("div")]
        .map(
          (row) =>
            `${row.querySelector("dt")?.textContent}: ${row.querySelector("dd")?.textContent}`,
        )
        .join("\n");
      try {
        await navigator.clipboard.writeText(text);
        if (signal.aborted) return;
        window.clearTimeout(copyResetTimer);
        copyStatus.hidden = true;
        setCopied(true);
        copyResetTimer = window.setTimeout(() => setCopied(false), 2000);
        if (dialog?.open && request === copyRequest) confirm();
      } catch {
        if (signal.aborted) return;
        window.clearTimeout(copyResetTimer);
        setCopied(false);
        const range = document.createRange();
        range.selectNodeContents(siteInfo);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        copyStatus.textContent = copy.dataset.copyError ?? "";
        copyStatus.hidden = false;
      }
    },
    { signal },
  );

  function showResult(result: NonNullable<ReturnType<typeof applicationResult>>) {
    if (!status || !region) return;
    status.classList.remove("sr-only");
    if (result.state === "success") {
      status.textContent = "";
      status.hidden = true;
      dismissResult = showToast(region.dataset.success ?? "", "success", region);
      return;
    }
    status.hidden = false;
    status.textContent =
      result.state === "error" && result.message
        ? result.message
        : (region.dataset[result.state] ?? region.dataset.error ?? "");
    const field = form?.elements.namedItem(result.field ?? "");
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
      field.setAttribute("aria-invalid", "true");
      field.setAttribute("aria-describedby", "link-form-feedback");
      status.id = "link-form-feedback";
      field.focus();
    } else status.focus();
  }
  if (initial) {
    openApplication();
    showResult(initial);
  }

  const submit = panel?.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (form && region && status && submit) {
    const image = form.querySelector<HTMLImageElement>("[data-captcha-image]")!;
    const refresh = form.querySelector<HTMLButtonElement>("[data-captcha-refresh]")!;
    const captchaStatus = form.querySelector<HTMLElement>("[data-captcha-status]")!;
    refresh.disabled = false;
    let objectUrl: string | undefined;
    signal.addEventListener(
      "abort",
      () => {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
      },
      { once: true },
    );
    image.addEventListener(
      "error",
      () => {
        captchaStatus.textContent = region.dataset.captchaLoadError ?? "";
      },
      { signal },
    );
    async function refreshCaptcha() {
      if (refresh.getAttribute("aria-disabled") === "true") return;
      refresh.setAttribute("aria-disabled", "true");
      // Announce loading without changing the centered dialog's height.
      captchaStatus.classList.add("sr-only");
      captchaStatus.textContent = region!.dataset.captchaLoading ?? "";
      try {
        const response = await fetch("/links/apply/captcha", { cache: "no-store", signal });
        if (signal.aborted) return;
        if (!response.ok) {
          captchaStatus.textContent =
            region!.dataset[
              response.status === 429
                ? "rateLimit"
                : response.status === 404
                  ? "closed"
                  : "captchaLoadError"
            ] ?? "";
          return;
        }
        const imageData = await response.blob();
        if (signal.aborted) return;
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        objectUrl = URL.createObjectURL(imageData);
        image.src = objectUrl;
        captchaStatus.textContent = "";
      } catch {
        if (!signal.aborted) captchaStatus.textContent = region!.dataset.captchaLoadError ?? "";
      } finally {
        refresh.removeAttribute("aria-disabled");
        captchaStatus.classList.remove("sr-only");
      }
    }
    refresh.addEventListener("click", () => void refreshCaptcha(), { signal });
    let sending = false;
    form.addEventListener(
      "submit",
      async (event) => {
        event.preventDefault();
        if (sending) return;
        sending = true;
        // Keep keyboard focus while the request is pending; `sending` prevents
        // repeat submissions without removing the focused control from the dialog.
        submit.setAttribute("aria-disabled", "true");
        submit.setAttribute("aria-busy", "true");
        status.hidden = false;
        status.classList.add("sr-only");
        status.textContent = region.dataset.sending ?? "";
        form.querySelectorAll("[aria-invalid]").forEach((element) => {
          element.removeAttribute("aria-invalid");
          element.removeAttribute("aria-describedby");
        });
        try {
          const body = new URLSearchParams();
          new FormData(form).forEach((value, key) => {
            if (typeof value === "string") body.append(key, value);
          });
          const response = await fetch(form.action, { method: "POST", body });
          // Halo may already be processing the submission. Only its old UI is gone.
          if (signal.aborted) return;
          const result = response.ok ? applicationResult(new URL(response.url)) : null;
          if (!result) {
            showResult({
              state: response.status === 403 ? "csrfError" : "error",
              field: null,
              message: null,
            });
          } else {
            showResult(result);
            if (result.state === "success") form.reset();
            if (result.state === "closed") submit.hidden = true;
          }
          // The plugin consumes the challenge on every accepted form request.
          const captcha = form.elements.namedItem("captchaCode") as HTMLInputElement;
          captcha.value = "";
          if (result?.state !== "closed") await refreshCaptcha();
        } catch {
          if (!signal.aborted) showResult({ state: "error", field: null, message: null });
        } finally {
          sending = false;
          submit.removeAttribute("aria-disabled");
          submit.removeAttribute("aria-busy");
        }
      },
      { signal },
    );
  }
});
