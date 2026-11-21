import "../css/components/article-share.css";
import { initArticleShare } from "./article-share";
import { initPostLike } from "./post-like";

const actions = document.querySelector<HTMLElement>("[data-post-actions]");
const dialog = document.querySelector<HTMLDialogElement>("#article-share");
if (actions) {
  initPostLike(actions);
  if (dialog) initArticleShare(actions, dialog);
}
