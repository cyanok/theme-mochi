import QRCode from "qrcode";

export function createQr(url: string): Promise<string> {
  return QRCode.toDataURL(url, { width: 280, margin: 4, errorCorrectionLevel: "M" });
}

type PosterContent = {
  url: string;
  title: string;
  excerpt: string;
  site: string;
  author: string;
  date: string;
  scanLabel: string;
  accent: string;
};

/** Wrap by measured glyphs so Chinese text and long URLs stay inside the card. */
export function wrapPosterText(
  context: Pick<CanvasRenderingContext2D, "measureText">,
  text: string,
  width: number,
  maxLines: number,
): string[] {
  const chars = Array.from(text.replace(/\s+/g, " ").trim());
  const lines: string[] = [];
  let line = "";
  for (let index = 0; index < chars.length; index++) {
    const next = line + chars[index];
    if (line && context.measureText(next).width > width) {
      if (lines.length === maxLines - 1) {
        while (line && context.measureText(line + "…").width > width)
          line = Array.from(line).slice(0, -1).join("");
        lines.push(line + "…");
        return lines;
      }
      lines.push(line.trim());
      line = chars[index];
    } else line = next;
  }
  if (line) lines.push(line.trim());
  return lines;
}

export async function createPoster(content: PosterContent): Promise<string> {
  await document.fonts.ready;
  const canvas = document.createElement("canvas");
  canvas.width = 900;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas unavailable");
  const font = getComputedStyle(document.documentElement).getPropertyValue("--font-sans").trim();
  context.font = `700 52px ${font}`;
  const title = wrapPosterText(context, content.title, 756, 5);
  context.font = `26px ${font}`;
  const excerpt = wrapPosterText(context, content.excerpt, 756, 5);
  const titleBottom = 190 + title.length * 72;
  const excerptTop = titleBottom + 36;
  const separatorY = excerptTop + excerpt.length * 44 + 64;
  canvas.height = separatorY + 280;
  // A light, high-contrast export remains readable in every destination, regardless of UI scheme.
  context.fillStyle = "#f8fafc";
  context.fillRect(0, 0, 900, canvas.height);
  context.fillStyle = "#fff";
  context.fillRect(24, 24, 852, canvas.height - 48);
  context.fillStyle = "#64748b";
  context.font = `600 26px ${font}`;
  context.fillText(wrapPosterText(context, content.site, 756, 1)[0] ?? "", 72, 105);
  context.fillStyle = content.accent;
  context.fillRect(72, 140, 64, 4);
  context.fillStyle = "#334155";
  context.font = `700 52px ${font}`;
  title.forEach((line, index) => context.fillText(line, 72, 214 + index * 72));
  context.fillStyle = "#475569";
  context.font = `26px ${font}`;
  excerpt.forEach((line, index) => context.fillText(line, 72, excerptTop + index * 44));
  context.strokeStyle = "#e2e8f0";
  context.beginPath();
  context.moveTo(72, separatorY);
  context.lineTo(828, separatorY);
  context.stroke();
  const qr = await QRCode.toCanvas(content.url, {
    width: 200,
    margin: 4,
    errorCorrectionLevel: "M",
  });
  context.drawImage(qr, 634, separatorY + 36);
  context.fillStyle = "#334155";
  context.font = `600 24px ${font}`;
  context.fillText(wrapPosterText(context, content.author, 500, 1)[0] ?? "", 72, separatorY + 78);
  context.fillStyle = "#64748b";
  context.font = `22px ${font}`;
  context.fillText(content.date, 72, separatorY + 118);
  context.fillText(
    wrapPosterText(context, content.scanLabel, 500, 1)[0] ?? "",
    72,
    separatorY + 182,
  );
  context.font = `18px ${font}`;
  context.fillText(
    wrapPosterText(context, new URL(content.url).hostname, 500, 1)[0] ?? "",
    72,
    separatorY + 214,
  );
  return canvas.toDataURL("image/png");
}
