export interface PhotoSlide {
  photoId: string;
  src: string;
  thumbnail: string;
  alt: string;
  width: number;
  height: number;
}

interface PhotoPage {
  items: {
    metadata: { name: string };
    spec: { url: string; cover?: string; displayName: string };
  }[];
  hasNext: boolean;
}

/** Fetch metadata in the same default order as the native gallery route. */
export async function loadPhotoScope(endpoint: string, group: string, signal: AbortSignal) {
  const photos = new Map<string, PhotoSlide>();
  const url = new URL(endpoint, location.href);
  url.searchParams.set("size", "100");
  if (group) url.searchParams.set("group", group);
  for (let page = 1; ; page++) {
    url.searchParams.set("page", String(page));
    const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error("Photo list unavailable");
    const result: PhotoPage = await response.json();
    signal.throwIfAborted();
    if (!Array.isArray(result.items)) throw new Error("Missing photo list");
    for (const photo of result.items) {
      photos.set(photo.metadata.name, {
        photoId: photo.metadata.name,
        src: photo.spec.url,
        thumbnail: photo.spec.cover || photo.spec.url,
        alt: photo.spec.displayName,
        width: 0,
        height: 0,
      });
    }
    if (!result.hasNext || !result.items.length) return [...photos.values()];
  }
}
