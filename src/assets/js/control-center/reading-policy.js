export function readingDelay(text) {
  const count = Array.from(text.replace(/\s/g, "")).length;
  return 1000 * Math.max(2, Math.min(10, Math.ceil(count / 90)));
}
// Count time only while the reader can see the body; a footer permalink alone
// should not create a finished record for a long article.
export function visibleReading(rect, height, guide, seenBody) {
  if (rect.bottom <= guide || rect.top >= height * 0.84) return null;
  const atEnd = rect.bottom <= height + 8;
  const bodyFits = rect.top >= 0 || rect.height <= height - guide;
  if (atEnd && !seenBody && !bodyFits) return null;
  return { atEnd };
}
