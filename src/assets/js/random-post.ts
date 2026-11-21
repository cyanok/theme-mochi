type PostPage = {
  total: number;
  items: { metadata: { name: string }; status: { permalink: string } }[];
};

/** A click reads at most two single-item pages, never a full post catalogue. */
export async function randomPost(
  currentName: string,
  base: string,
  signal: AbortSignal,
  request: typeof fetch = fetch,
  random: () => number = Math.random,
): Promise<string | null> {
  const url = new URL("/apis/api.content.halo.run/v1alpha1/posts", base);
  url.searchParams.set("size", "1");
  url.searchParams.append("fieldSelector", "spec.visible=PUBLIC");
  url.searchParams.append("fieldSelector", "status.hideFromList!=true");
  if (currentName) url.searchParams.append("fieldSelector", `metadata.name!=${currentName}`);
  url.searchParams.set("sort", "metadata.name,asc");
  async function page(number: number): Promise<PostPage> {
    url.searchParams.set("page", String(number));
    const response = await request(url.href, {
      signal,
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!response.ok) throw new Error("Post query failed");
    const result = (await response.json()) as PostPage;
    if (!Number.isSafeInteger(result.total) || result.total < 0 || !Array.isArray(result.items))
      throw new Error("Invalid post list");
    return result;
  }
  const first = await page(1);
  if (!first.total) return null;
  const chosenPage = Math.floor(random() * first.total) + 1;
  const chosen = chosenPage === 1 ? first : await page(chosenPage);
  const post = chosen.items[0];
  // Publishing may change between the two requests. Do not loop or reload this article.
  if (!post || post.metadata.name === currentName) return null;
  if (!post.status.permalink) throw new Error("Missing permalink");
  const destination = new URL(post.status.permalink, base);
  if (!/^https?:$/.test(destination.protocol)) throw new Error("Invalid permalink");
  return destination.href;
}
