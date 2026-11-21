export function visibleComment(item, subject) {
  const ref = item?.spec?.subjectRef;
  return (
    item?.metadata?.name &&
    !item.metadata.deletionTimestamp &&
    item.spec.approved === true &&
    !item.spec.hidden &&
    !item.spec.commentName &&
    ref?.group === subject.group &&
    ref.version === "v1alpha1" &&
    ref.kind === subject.kind &&
    ref.name === subject.id
  );
}
export function subject(row) {
  const moment = row.kind === "moment";
  return {
    id: row.id,
    kind: moment ? "Moment" : row.kind === "page" ? "SinglePage" : "Post",
    group: moment ? "moment.halo.run" : "content.halo.run",
    row,
  };
}

export function commentPath(row, id, commentNext) {
  const hash = commentNext ? "#comment-next-comment-" + encodeURIComponent(id) : "#comments";
  return row.kind === "moment"
    ? "/moments?thread=" +
        encodeURIComponent(row.id) +
        (commentNext ? hash : "#comments-" + encodeURIComponent(row.id))
    : row.path + hash;
}

export async function siteDiscussionAvailable(config, checkArchiveWidget) {
  if (config.comments !== "true") return false;
  if (config.commentWidget === "true" || config.commentNext === "true") return true;
  return checkArchiveWidget();
}
