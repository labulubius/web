import type { Category, Site } from "../nav/sites";
import type { PersonalTask, TaskProject } from "../tasks/task-types";

export type SearchPage = { href: string; label: string };

export type SearchResult =
  | { kind: "page"; id: string; title: string; detail: string; href: string }
  | { kind: "task"; id: string; taskId: string; projectId: string | null; title: string; detail: string; href: string }
  | { kind: "site"; id: string; title: string; detail: string; href: string; iconUrl: string | null };

export const SITE_RESULT_LIMIT = 8;
export const TASK_RESULT_LIMIT = 8;

function siteCategoryIds(site: Site): string[] {
  return site.category_ids && site.category_ids.length > 0 ? site.category_ids : [site.category_id];
}

function taskProjectIds(task: PersonalTask): string[] {
  if (Array.isArray(task.projectIds)) {
    return [...new Set(task.projectIds.filter(Boolean))];
  }
  return task.projectId ? [task.projectId] : [];
}

export function normalizeQuery(query: string) {
  return query.trim().toLowerCase();
}

/**
 * Match quality for an already normalized keyword, lower is better:
 * 0 exact title, 1 title prefix, 2 word prefix in title, 3 title contains, 4 another field contains.
 */
export function matchScore(keyword: string, title: string, fields: string[] = []): number | null {
  const name = title.toLowerCase();
  if (name === keyword) return 0;
  if (name.startsWith(keyword)) return 1;
  if (name.split(/[\s\-_./]+/).some((word) => word.startsWith(keyword))) return 2;
  if (name.includes(keyword)) return 3;
  if (fields.some((field) => field.toLowerCase().includes(keyword))) return 4;
  return null;
}

/** Only web URLs may be opened from search results; anything else (for example `javascript:`) is dropped. */
export function isOpenableUrl(url: string) {
  try {
    const { protocol } = new URL(url);
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}

function siteHost(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** Pages matching the query, best match first; an empty query lists every page in toolbar order. */
export function searchPages(pages: SearchPage[], query: string): SearchResult[] {
  const keyword = normalizeQuery(query);
  return pages
    .map((page, index) => ({ page, index, score: keyword ? matchScore(keyword, page.label, [page.href]) : 0 }))
    .filter((entry): entry is typeof entry & { score: number } => entry.score !== null)
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map(({ page }) => ({ kind: "page", id: `page:${page.href}`, title: page.label, detail: page.href, href: page.href }));
}

/**
 * Personal tasks matching the query by title, description, project names, or dates.
 * Better matches come first, then original list order.
 */
export function searchTasks(
  tasks: PersonalTask[],
  projects: TaskProject[],
  query: string,
  limit = TASK_RESULT_LIMIT,
): SearchResult[] {
  const keyword = normalizeQuery(query);
  if (!keyword) return [];
  const projectNameById = new Map(projects.map((project) => [project.id, project.name]));
  const ranked = tasks
    .map((task, index) => {
      const ids = taskProjectIds(task);
      const projectNames = ids
        .map((id) => projectNameById.get(id))
        .filter((name): name is string => Boolean(name));
      const projectLabel = projectNames.length > 0 ? projectNames.join(" · ") : "Uncategorized";
      const fields = [task.description, ...projectNames, projectLabel, task.startDate ?? "", task.endDate ?? ""];
      return {
        task,
        index,
        primaryProjectId: ids[0] ?? null,
        projectLabel,
        score: matchScore(keyword, task.title, fields),
      };
    })
    .filter((entry): entry is typeof entry & { score: number } => entry.score !== null)
    .sort((a, b) => a.score - b.score || a.index - b.index);

  return ranked.slice(0, limit).map(({ task, primaryProjectId, projectLabel }) => {
    const parts = [projectLabel];
    if (task.startDate && task.endDate) {
      parts.push(task.startDate === task.endDate ? task.startDate : `${task.startDate} – ${task.endDate}`);
    } else if (task.endDate) {
      parts.push(`Due ${task.endDate}`);
    } else if (task.startDate) {
      parts.push(`Starts ${task.startDate}`);
    }
    return {
      kind: "task",
      id: `task:${task.id}`,
      taskId: task.id,
      projectId: primaryProjectId,
      title: task.title,
      detail: parts.join(" · "),
      href: "/",
    };
  });
}

/**
 * Websites from every category matching the query (including multi-group assignments).
 * Better matches come first, then Navigator order. An empty query returns no sites so
 * the panel starts cleanly with Pages until the user types a keyword.
 */
export function searchSites(sites: Site[], categories: Category[], query: string, limit = SITE_RESULT_LIMIT): SearchResult[] {
  const keyword = normalizeQuery(query);
  if (!keyword) return [];
  const categoryName = new Map(categories.map((category) => [category.id, category.name]));
  const openable = sites.filter((site) => isOpenableUrl(site.url));
  const ranked = openable
    .map((site) => {
      const names = siteCategoryIds(site)
        .map((id) => categoryName.get(id))
        .filter((name): name is string => Boolean(name));
      return {
        site,
        names,
        score: matchScore(keyword, site.name, [site.description, site.url, ...names]),
      };
    })
    .filter((entry): entry is typeof entry & { score: number } => entry.score !== null)
    .sort((a, b) => a.score - b.score
      || a.site.sort_order - b.site.sort_order
      || a.site.name.localeCompare(b.site.name));

  return ranked.slice(0, limit).map(({ site, names }) => {
    const label = names.join(" · ");
    return {
      kind: "site",
      id: `site:${site.id}`,
      title: site.name,
      detail: label ? `${siteHost(site.url)} · ${label}` : siteHost(site.url),
      href: site.url,
      iconUrl: site.icon_url,
    };
  });
}

export type ShortcutKeys = { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean };

/** Ctrl+K or ⌘K opens search anywhere; `/` opens it only when the user is not typing in a field. */
export function isSearchShortcut(event: ShortcutKeys, typingInField: boolean) {
  if (event.altKey) return false;
  if (event.metaKey || event.ctrlKey) return !event.shiftKey && event.key.toLowerCase() === "k";
  return event.key === "/" && !typingInField;
}
