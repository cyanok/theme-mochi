const units: [Intl.RelativeTimeFormatUnit, number][] = [
  ["month", 30 * 86400],
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
  ["second", 1],
];

export function formatMomentTime(
  dateTime: string,
  now: number,
  locale: string,
  justNow: string,
): string | null {
  const timestamp = Date.parse(dateTime);
  if (!Number.isFinite(timestamp)) return null;
  const elapsed = Math.max(0, (now - timestamp) / 1000);
  if (elapsed < 10) return justNow;
  if (elapsed >= 360 * 86400) return new Intl.DateTimeFormat(locale).format(timestamp);
  const [unit, size] = units.find(([, duration]) => elapsed >= duration)!;
  const chinese = locale.toLowerCase().startsWith("zh");
  return new Intl.RelativeTimeFormat(locale, {
    numeric: "always",
    style: chinese ? "short" : "long",
  })
    .formatToParts(-Math.floor(elapsed / size), unit)
    .map((part) => part.value + (chinese && part.type === "integer" ? " " : ""))
    .join("");
}
