/** The server permalink is the source of truth; reading anchors never enter a share. */
export function articleShareUrl(permalink: string, base: string): string {
  const url = new URL(permalink, base);
  if (!/^https?:$/.test(url.protocol)) throw new Error("Unsupported article URL");
  url.hash = "";
  return url.href;
}

export function socialShareUrl(channel: string, url: string, title: string): string | undefined {
  const targets: Record<string, [string, Record<string, string>]> = {
    weibo: ["https://service.weibo.com/share/share.php", { url, title }],
    x: ["https://twitter.com/intent/tweet", { url, text: title }],
    telegram: ["https://t.me/share/url", { url, text: title }],
    facebook: ["https://www.facebook.com/sharer/sharer.php", { u: url }],
  };
  const target = targets[channel];
  if (!target) return;
  const link = new URL(target[0]);
  link.search = new URLSearchParams(target[1]).toString();
  return link.href;
}
