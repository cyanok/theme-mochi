// Comment Next 1.1.1 hardcodes 15px inside the Shadow DOM, independent of the host font variable.
const touchInputStyle = `
  @media (any-pointer: coarse) {
    .comment-next-root :is(
      [role="textbox"][contenteditable="true"],
      textarea,
      input:not([type]),
      input:is([type="text"], [type="email"], [type="url"], [type="search"], [type="password"], [type="tel"], [type="number"])
    ) {
      font-size: max(16px, 1rem);
    }
  }
`;

export function initCommentInputSize(region: HTMLElement) {
  if (!region.ownerDocument.querySelector('#mc-resources[data-comment-next="true"]')) return;
  for (const host of region.querySelectorAll<HTMLElement>("comment-widget, comment-next")) {
    void customElements.whenDefined(host.localName).then(() => {
      const shadow = host.isConnected ? host.shadowRoot : null;
      if (!shadow || shadow.querySelector("style[data-mochi-comment-input]")) return;
      const style = host.ownerDocument.createElement("style");
      style.dataset.mochiCommentInput = "";
      style.textContent = touchInputStyle;
      shadow.append(style);
    });
  }
}
