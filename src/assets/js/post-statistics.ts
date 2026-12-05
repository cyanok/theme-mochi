export interface StatisticsPost {
  metadata: { name: string; labels?: Record<string, string> };
  spec: { visible: string; title: string; categories?: string[] };
  status?: { hideFromList?: boolean; permalink?: string };
  stats?: { visit: number };
  categories?: { metadata: { name: string }; spec: { displayName: string } }[];
}

export interface StatisticsPage {
  items: StatisticsPost[];
  hasNext: boolean;
}

export interface PostStatistics {
  total: number;
  visits: number;
  writing: WritingPost[];
  start: string;
  today: string;
  days: Map<string, number>;
  years: Map<number, number>;
  categories: Map<string, { name: string; count: number }>;
}

export interface WritingPost {
  date: string;
  title: string;
  href: string;
}

export function writingMonths(today: string) {
  const date = calendarDate(today);
  return Array.from({ length: 12 }, (_, index) => {
    const first = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 11 + index, 1));
    const month = first.toISOString().slice(0, 7);
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
    return {
      month,
      blocks: [1, 8, 15, 22].map((day, block) => ({
        start: `${month}-${String(day).padStart(2, "0")}`,
        end: `${month}-${String(block === 3 ? last.getUTCDate() : day + 6).padStart(2, "0")}`,
      })),
    };
  });
}

const dayMilliseconds = 86_400_000;

export function calendarDate(value: string): Date {
  const date = new Date(`${value}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new Error("Invalid archive date");
  }
  return date;
}

export function statisticsWindow(today: string) {
  const end = calendarDate(today);
  const year = end.getUTCFullYear();
  // 公历减一年：闰日的上一年落在二月最后一天，不滚到三月。
  const start = new Date(Date.UTC(year - 1, end.getUTCMonth(), 1));
  const lastDay = new Date(Date.UTC(year - 1, end.getUTCMonth() + 1, 0)).getUTCDate();
  start.setUTCDate(Math.min(end.getUTCDate(), lastDay));
  const days = new Map<string, number>();
  for (let time = start.getTime(); time <= end.getTime(); time += dayMilliseconds) {
    days.set(new Date(time).toISOString().slice(0, 10), 0);
  }
  return {
    start: start.toISOString().slice(0, 10),
    days,
    years: new Map(Array.from({ length: 20 }, (_, index) => [year - 19 + index, 0])),
  };
}

export function statisticsUrl(page: number): string {
  const params = new URLSearchParams({ page: String(page), size: "100" });
  params.append("fieldSelector", "spec.visible=PUBLIC");
  params.append("fieldSelector", "status.hideFromList!=true");
  params.append("sort", "spec.publishTime,asc");
  params.append("sort", "metadata.name,asc");
  return `/apis/api.content.halo.run/v1alpha1/posts?${params}`;
}

export async function fetchStatisticsPage(
  url: string,
  signal: AbortSignal,
): Promise<StatisticsPage> {
  const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`Statistics request failed: ${response.status}`);
  const page: StatisticsPage = await response.json();
  if (!Array.isArray(page.items) || typeof page.hasNext !== "boolean") {
    throw new Error("Incomplete statistics response");
  }
  return page;
}

export async function collectPostStatistics(
  today: string,
  signal: AbortSignal,
  fetchPage = fetchStatisticsPage,
): Promise<PostStatistics> {
  const result: PostStatistics = {
    total: 0,
    visits: 0,
    writing: [],
    today,
    ...statisticsWindow(today),
    categories: new Map(),
  };
  const writingStart = `${writingMonths(today)[0].month}-01`;
  const seen = new Set<string>();
  for (let pageNumber = 1; ; pageNumber += 1) {
    signal.throwIfAborted();
    const page = await fetchPage(statisticsUrl(pageNumber), signal);
    signal.throwIfAborted();
    for (const post of page.items) {
      if (
        post.spec.visible !== "PUBLIC" ||
        post.status?.hideFromList === true ||
        seen.has(post.metadata.name)
      )
        continue;
      const labels = post.metadata.labels ?? {};
      const dateText = ["year", "month", "day"]
        .map((part) =>
          labels[`content.halo.run/archive-${part}`]?.padStart(part === "year" ? 4 : 2, "0"),
        )
        .join("-");
      // 缺少服务端归档日期时不能冒充完整结果，也不能按浏览器时区猜日期。
      const date = calendarDate(dateText);
      seen.add(post.metadata.name);
      result.total += 1;
      result.visits += post.stats?.visit ?? 0;
      if (dateText >= writingStart && dateText <= today) {
        result.writing.push({
          date: dateText,
          title: post.spec.title,
          href: post.status?.permalink ?? "",
        });
      }
      if (result.days.has(dateText)) result.days.set(dateText, result.days.get(dateText)! + 1);
      const year = date.getUTCFullYear();
      if (result.years.has(year)) result.years.set(year, result.years.get(year)! + 1);
      const key = post.spec.categories?.[0] ?? "";
      const category = result.categories.get(key) ?? {
        name: key
          ? (post.categories?.find((item) => item.metadata.name === key)?.spec.displayName ?? key)
          : "",
        count: 0,
      };
      category.count += 1;
      result.categories.set(key, category);
    }
    if (!page.hasNext) return result;
  }
}

// Keep one in-flight task or successful result; a failed load can be retried.
export function createStatisticsLoader(today: string) {
  let task: Promise<PostStatistics> | undefined;
  let controller: AbortController | undefined;
  return {
    load(this: void) {
      if (!task) {
        controller = new AbortController();
        task = collectPostStatistics(today, controller.signal).then(
          (data) => {
            controller = undefined;
            return data;
          },
          (error: unknown) => {
            task = undefined;
            controller = undefined;
            throw error;
          },
        );
      }
      return task;
    },
    cancel(this: void) {
      controller?.abort();
    },
  };
}
