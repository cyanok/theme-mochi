export function markReadingMenu(navigation: HTMLElement | null, base: string) {
  if (!navigation) return;
  const origin = new URL(base).origin;
  const brand = navigation.closest("header")?.querySelector<HTMLAnchorElement>("a.brand[href]");
  const home = brand?.hasAttribute("data-reading-home-link") ? brand.href : undefined;
  const footerDestinations = {
    links: navigation.dataset.readingLinks,
    message: navigation.dataset.readingMessage,
  };
  const destinations = [
    navigation.dataset.readingBlog,
    navigation.dataset.readingArchives,
    navigation.dataset.readingCategories,
    navigation.dataset.readingTags,
    navigation.dataset.readingPhotos,
    navigation.dataset.readingMoments,
    ...Object.values(footerDestinations),
    home,
  ]
    .filter((path): path is string => Boolean(path))
    .map((path) => new URL(path, base).href);
  const blog = navigation.dataset.readingBlog;
  if (brand && (brand.href === home || (blog && brand.href === new URL(blog, base).href)))
    mark(brand);
  navigation.querySelectorAll<HTMLAnchorElement>("a[href]").forEach((link) => {
    if (link.hasAttribute("data-reading-page-link") || destinations.includes(link.href)) mark(link);
  });
  const footerLinks = navigation.ownerDocument.querySelectorAll<HTMLAnchorElement>(
    "#site-footer .footer-groups a[href]",
  );
  for (const [name, path] of Object.entries(footerDestinations)) {
    if (!path) continue;
    const destination = new URL(path, base).href;
    footerLinks.forEach((link) => {
      if (link.href === destination && isSameTab(link)) link.dataset.readingEntry = name;
    });
  }

  function mark(link: HTMLAnchorElement) {
    if (isSameTab(link)) link.setAttribute("data-reading-navigation", "");
  }

  function isSameTab(link: HTMLAnchorElement) {
    return link.origin === origin && (!link.target || link.target === "_self");
  }
}
