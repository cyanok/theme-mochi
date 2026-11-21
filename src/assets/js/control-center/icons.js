const resources = document.querySelector("#mc-resources");
export function icon(name) {
  return resources?.content.querySelector(`[data-icon="${name}"]`)?.outerHTML ?? "";
}
