import { soundConfirmation } from "./sound";
import { showToast } from "./toast";

export function initCodeBlocks(
  root: HTMLElement,
  loadHighlight = () => import("./code-highlight"),
) {
  const doc = root.ownerDocument;
  const blocks: { code: HTMLElement; source: string; language: string }[] = [];
  const chinese = doc.documentElement.lang.startsWith("zh");
  const copyLabel = chinese ? "复制代码" : "Copy code";
  root.querySelectorAll<HTMLElement>("pre > code").forEach((code) => {
    const pre = code.parentElement!;
    const language = /\blang(?:uage)?-([\w-]+)/i
      .exec(`${code.className} ${pre.className}`)?.[1]
      ?.toLowerCase();
    if (
      code.children.length ||
      pre.children.length !== 1 ||
      code.closest(
        ".code-block, shiki-code, text-diagram, .mermaid, .katex, .hljs, .shiki, .nohighlight, .no-highlight",
      ) ||
      language === "mermaid" ||
      language === "math" ||
      !code.textContent
    )
      return;

    const source = code.textContent;
    const wrapper = doc.createElement("div");
    wrapper.className = "code-block";
    pre.before(wrapper);
    wrapper.append(pre);
    if (!pre.hasAttribute("tabindex")) pre.tabIndex = 0;
    pre.setAttribute("aria-label", chinese ? "代码，可横向滚动" : "Code, horizontally scrollable");

    if (language) blocks.push({ code, source, language });

    const button = doc.createElement("button");
    button.type = "button";
    button.className = "code-copy";
    button.setAttribute("aria-label", copyLabel);
    button.title = copyLabel;
    button.innerHTML = COPY_ICON;
    let copying = false;
    button.addEventListener("click", async (event) => {
      if (copying) return;
      copying = true;
      const confirm = soundConfirmation(event);
      // Keep the focused control in place while preventing repeated requests.
      button.setAttribute("aria-disabled", "true");
      try {
        await doc.defaultView!.navigator.clipboard.writeText(source);
        showToast(chinese ? "代码已复制" : "Code copied", "success", button);
        if (button.isConnected) confirm();
      } catch {
        showToast(
          chinese ? "复制失败，请手动选择代码" : "Copy failed. Select the code manually.",
          "error",
          button,
        );
      } finally {
        copying = false;
        button.removeAttribute("aria-disabled");
      }
    });

    const footer = doc.createElement("div");
    footer.className = "code-footer";
    const lines = source.replace(/\r?\n$/, "").split(/\r?\n/).length;
    for (const text of [
      language || "text",
      chinese ? `${lines} 行` : `Lines: ${lines}`,
      doc.characterSet,
    ]) {
      const item = doc.createElement("span");
      item.textContent = text;
      footer.append(item);
    }
    wrapper.append(button, footer);
  });
  if (blocks.length) {
    void loadHighlight()
      .then(({ highlightCode }) => highlightCode(blocks))
      .catch(() => {
        // Structure, original text and copy remain usable if optional coloring fails.
      });
  }
}

// MingCute copy-2-line, Apache-2.0; license is shipped with the theme.
const COPY_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M17 20.057c-.063 1.1-.843 1.88-1.943 1.943H3.943c-.445-.026-.846-.153-1.198-.435c-.47-.377-.711-.915-.745-1.508V8.943c.026-.445.153-.846.435-1.198c.377-.47.915-.711 1.508-.745h11.114c1.1.063 1.88.843 1.943 1.943ZM4.006 9.006v10.988h10.988V9.006ZM18 17v-2l1.994-.006V4.006H9.006L9 6H7V3.943c.034-.593.275-1.131.745-1.508c.352-.282.753-.409 1.198-.435h11.114c.445.026.846.153 1.198.435c.47.377.711.915.745 1.508v11.114c-.026.445-.153.846-.435 1.198c-.377.47-.915.711-1.508.745Z"/></svg>';
