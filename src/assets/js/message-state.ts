/** The public fields used from comment-next 1.1.1; GET responses are not created-event objects. */
export interface MessageRecord {
  metadata: { name: string; creationTimestamp?: string; deletionTimestamp?: string };
  spec: {
    content?: string;
    creationTime?: string;
    approved?: boolean;
    hidden?: boolean;
    commentName?: string;
    top?: boolean;
    priority?: number;
  };
  owner?: { displayName?: string; avatar?: string; role?: string };
  status?: { visibleReplyCount?: number };
  top?: boolean;
  priority?: number;
}

export interface MessagePage {
  page: number;
  hasNext: boolean;
  total?: number;
  items: MessageRecord[];
  pinnedItems?: MessageRecord[];
}

export function isPublicMessage(item: MessageRecord): boolean {
  return Boolean(
    item.metadata?.name &&
    !item.metadata.deletionTimestamp &&
    item.spec?.approved === true &&
    item.spec.hidden !== true,
  );
}

export function isWallMessage(item: MessageRecord): boolean {
  return isPublicMessage(item) && !item.spec.commentName && item.owner?.role !== "admin";
}

export function mergeMessages(
  previous: MessageRecord[],
  page: MessagePage,
  wall: boolean,
): MessageRecord[] {
  const records = new Map(previous.map((item) => [item.metadata.name, item]));
  const accepts = wall ? isWallMessage : isPublicMessage;
  for (const item of [...(wall ? (page.pinnedItems ?? []) : []), ...page.items]) {
    if (!item.metadata?.name) continue;
    if (accepts(item)) records.set(item.metadata.name, item);
    else records.delete(item.metadata.name);
  }
  const result = [...records.values()];
  if (wall) {
    result.sort((a, b) => {
      const aPinned = Boolean(a.top ?? a.spec.top);
      const bPinned = Boolean(b.top ?? b.spec.top);
      return (
        Number(bPinned) - Number(aPinned) ||
        (aPinned
          ? (a.priority ?? a.spec.priority ?? 0) - (b.priority ?? b.spec.priority ?? 0)
          : 0) ||
        (b.spec.creationTime ?? b.metadata.creationTimestamp ?? "").localeCompare(
          a.spec.creationTime ?? a.metadata.creationTimestamp ?? "",
        ) ||
        a.metadata.name.localeCompare(b.metadata.name)
      );
    });
  }
  // Replies retain the API's pinned/priority/oldest-first order across pages.
  return result;
}

type ReadMessagePage = (page: number, signal: AbortSignal) => Promise<MessagePage>;

/** Keeps pagination independent of client-side public/admin filtering. */
export class MessageFeed {
  items: MessageRecord[] = [];
  total?: number;
  nextPage = 1;
  hasNext = true;
  loading = false;
  private revision = 0;
  private controller?: AbortController;
  private read: ReadMessagePage;
  private wall: boolean;

  constructor(read: ReadMessagePage, wall: boolean) {
    this.read = read;
    this.wall = wall;
  }

  cancel() {
    this.revision++;
    this.controller?.abort();
    this.loading = false;
  }

  async load(): Promise<boolean> {
    if (this.loading || !this.hasNext) return false;
    const revision = ++this.revision;
    const controller = new AbortController();
    this.controller = controller;
    this.loading = true;
    const known = new Set(this.items.map((item) => item.metadata.name));
    try {
      do {
        const page = await this.read(this.nextPage, controller.signal);
        if (revision !== this.revision) return false;
        this.validate(page, this.nextPage);
        this.items = mergeMessages(this.items, page, this.wall);
        this.total = page.total;
        this.nextPage = page.page + 1;
        this.hasNext = page.hasNext;
      } while (this.hasNext && !this.items.some((item) => !known.has(item.metadata.name)));
      return true;
    } finally {
      if (revision === this.revision) this.loading = false;
    }
  }

  async refresh(): Promise<boolean> {
    const through = Math.max(1, this.nextPage - 1);
    this.cancel();
    const revision = ++this.revision;
    const controller = new AbortController();
    this.controller = controller;
    this.loading = true;
    let items: MessageRecord[] = [];
    let nextPage = 1;
    let hasNext = true;
    let total: number | undefined;
    try {
      do {
        const page = await this.read(nextPage, controller.signal);
        if (revision !== this.revision) return false;
        this.validate(page, nextPage);
        items = mergeMessages(items, page, this.wall);
        total = page.total;
        nextPage = page.page + 1;
        hasNext = page.hasNext;
      } while (hasNext && (nextPage <= through || items.length === 0));
      // Commit a refresh together, so a failed reread never erases the visible wall.
      this.items = items;
      this.total = total;
      this.nextPage = nextPage;
      this.hasNext = hasNext;
      return true;
    } finally {
      if (revision === this.revision) this.loading = false;
    }
  }

  private validate(page: MessagePage, requestedPage: number) {
    if (
      page.page !== requestedPage ||
      !Array.isArray(page.items) ||
      typeof page.hasNext !== "boolean" ||
      (page.total !== undefined && (!Number.isSafeInteger(page.total) || page.total < 0)) ||
      (page.pinnedItems !== undefined && !Array.isArray(page.pinnedItems))
    )
      throw new Error("Unexpected comment page");
  }
}

export function messagePaper(name: string): number {
  let value = 0;
  for (const character of name) value = (value * 31 + character.charCodeAt(0)) >>> 0;
  return value % 5;
}
