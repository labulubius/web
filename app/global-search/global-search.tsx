"use client";

import { CheckCircle2, ExternalLink, Globe2, type LucideIcon, Search, Star, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { type CSSProperties, type KeyboardEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { AccessibleDialog } from "../accessible-dialog";
import type { Category, Site } from "../nav/sites";
import { useSiteAuth } from "../site-auth";
import { setPendingTaskId } from "../tasks/task-navigation";
import type { PersonalTask, TaskData, TaskProject } from "../tasks/task-types";
import { isOpenableUrl, isSearchShortcut, searchPages, searchSites, searchTasks, type SearchResult } from "./search-index";
import "./global-search.css";

// Reopening the panel refreshes owner data loaded longer ago than this.
const SITE_CACHE_MS = 60_000;

type SearchPageLink = { href: string; label: string; icon: LucideIcon };

type OwnerSearchState = {
  status: "idle" | "loading" | "ready" | "error";
  sites: Site[];
  categories: Category[];
  tasks: PersonalTask[];
  projects: TaskProject[];
  loadedAt: number;
};

function highlightMatch(text: string, query: string) {
  const keyword = query.trim();
  if (!keyword) return text;
  const lower = text.toLowerCase();
  const needle = keyword.toLowerCase();
  const idx = lower.indexOf(needle);
  if (idx < 0) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="global-search-mark">{text.slice(idx, idx + keyword.length)}</mark>
      {text.slice(idx + keyword.length)}
    </>
  );
}

function isTypingTarget(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

/**
 * Toolbar search over site pages and, for the site owner, personal tasks and Navigator websites.
 * Signed-out visitors and non-owners only search pages; no private data is requested for them.
 */
export function GlobalSearch({ pages }: { pages: SearchPageLink[] }) {
  const { supabase, isAdmin, loading: authLoading } = useSiteAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [siteState, setSiteState] = useState<OwnerSearchState>({
    status: "idle",
    sites: [],
    categories: [],
    tasks: [],
    projects: [],
    loadedAt: 0,
  });
  const request = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Where the toolbar button sits, so the panel opens in place over it (GitHub-style).
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null);
  const baseId = useId();
  const titleId = `${baseId}-title`;
  const listId = `${baseId}-results`;
  const optionId = (index: number) => `${baseId}-option-${index}`;

  const measureTrigger = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    setAnchor(rect ? { top: rect.top, right: window.innerWidth - rect.right } : null);
  }, []);

  const openSearch = useCallback(() => {
    measureTrigger(); setQuery(""); setActiveIndex(0); setOpen(true);
  }, [measureTrigger]);

  useEffect(() => {
    if (!open) return;
    window.addEventListener("resize", measureTrigger);
    return () => window.removeEventListener("resize", measureTrigger);
  }, [open, measureTrigger]);

  const closeSearch = useCallback(() => {
    setOpen(false);
    // A failed load is retried the next time the panel opens.
    setSiteState((current) => current.status === "error" ? { ...current, status: "idle" } : current);
  }, []);

  const loadOwnerData = useCallback(async () => {
    const current = ++request.current;
    setSiteState((state) => ({ ...state, status: "loading" }));

    const navPromise = Promise.all([
      supabase.from("navigator_categories").select("*").order("sort_order").order("name"),
      supabase.from("navigator_sites").select("*").order("sort_order").order("name"),
      supabase.from("navigator_site_categories").select("site_id, category_id, sort_order").order("sort_order"),
    ]);

    const tasksPromise = (async (): Promise<TaskData | null> => {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) return null;
      const response = await fetch("/api/tasks", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      if (!response.ok) return null;
      const body = (await response.json()) as { data?: TaskData } & Partial<TaskData>;
      return body.data ?? (Array.isArray(body.tasks) ? (body as TaskData) : null);
    })();

    const [navSettled, tasksSettled] = await Promise.allSettled([navPromise, tasksPromise]);
    if (current !== request.current) return;

    let categories: Category[] = [];
    let sites: Site[] = [];
    let navOk = false;
    if (navSettled.status === "fulfilled") {
      const [categoryResult, siteResult, linkResult] = navSettled.value;
      if (!categoryResult.error && !siteResult.error) {
        navOk = true;
        categories = (categoryResult.data ?? []) as Category[];
        const linksBySite = new Map<string, string[]>();
        if (!linkResult.error && Array.isArray(linkResult.data)) {
          for (const row of linkResult.data as { site_id: string; category_id: string }[]) {
            const list = linksBySite.get(row.site_id) ?? [];
            list.push(row.category_id);
            linksBySite.set(row.site_id, list);
          }
        }
        sites = (siteResult.data ?? []).map((site) => {
          const base = { ...site, is_favorite: site.is_favorite === true } as Site;
          const ids = linksBySite.get(base.id);
          return ids && ids.length > 0 ? { ...base, category_ids: [...new Set(ids)] } : base;
        });
      }
    }

    let tasks: PersonalTask[] = [];
    let projects: TaskProject[] = [];
    let tasksOk = false;
    if (tasksSettled.status === "fulfilled" && tasksSettled.value) {
      tasksOk = true;
      tasks = Array.isArray(tasksSettled.value.tasks) ? tasksSettled.value.tasks : [];
      projects = Array.isArray(tasksSettled.value.projects) ? tasksSettled.value.projects : [];
    }

    if (!navOk && !tasksOk) {
      setSiteState((state) => ({ ...state, status: "error" }));
      return;
    }

    setSiteState((prev) => ({
      status: "ready",
      categories: navOk ? categories : prev.categories,
      sites: navOk ? sites : prev.sites,
      tasks: tasksOk ? tasks : prev.tasks,
      projects: tasksOk ? projects : prev.projects,
      loadedAt: Date.now(),
    }));
  }, [supabase]);

  // Private tasks and websites are owner-only: load lazily, and only once the owner check has passed.
  useEffect(() => {
    if (!open || authLoading || !isAdmin) return;
    const stale = siteState.status === "idle" || (siteState.status === "ready" && Date.now() - siteState.loadedAt > SITE_CACHE_MS);
    if (!stale) return;
    const timer = window.setTimeout(() => void loadOwnerData(), 0);
    return () => window.clearTimeout(timer);
  }, [open, authLoading, isAdmin, siteState.status, siteState.loadedAt, loadOwnerData]);

  useEffect(() => {
    if (authLoading || isAdmin) return;
    request.current++;
    const reset = window.setTimeout(() => {
      setSiteState({ status: "idle", sites: [], categories: [], tasks: [], projects: [], loadedAt: 0 });
    }, 0);
    return () => window.clearTimeout(reset);
  }, [authLoading, isAdmin]);

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || !isSearchShortcut(event, isTypingTarget(event.target))) return;
      if (open) {
        event.preventDefault();
        closeSearch();
        return;
      }
      // Leave other dialogs (sign in, Navigator and task forms) in charge of the keyboard.
      if (document.querySelector("[role=\"dialog\"]")) return;
      event.preventDefault();
      openSearch();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, openSearch, closeSearch]);

  const pageResults = useMemo(() => searchPages(pages, query), [pages, query]);
  const taskResults = useMemo(
    () => isAdmin ? searchTasks(siteState.tasks, siteState.projects, query) : [],
    [isAdmin, siteState.tasks, siteState.projects, query],
  );
  const siteResults = useMemo(
    () => isAdmin ? searchSites(siteState.sites, siteState.categories, query) : [],
    [isAdmin, siteState.sites, siteState.categories, query],
  );
  const results = useMemo(() => [...pageResults, ...taskResults, ...siteResults], [pageResults, taskResults, siteResults]);
  const active = results.length ? Math.min(activeIndex, results.length - 1) : -1;

  useEffect(() => {
    if (!open || active < 0) return;
    document.getElementById(optionId(active))?.scrollIntoView({ block: "nearest" });
  });

  function activate(result: SearchResult) {
    if (result.kind === "page") {
      closeSearch();
      router.push(result.href);
      return;
    }
    if (result.kind === "task") {
      closeSearch();
      const nextView = result.projectId ? "project" : "important";
      try {
        window.localStorage.setItem(
          "site-tasks-location-v1",
          JSON.stringify({ version: 2, view: nextView, projectId: result.projectId }),
        );
        setPendingTaskId(result.taskId);
      } catch {
        // Storage may be disabled.
      }
      window.dispatchEvent(new CustomEvent("labulubius:open-task", {
        detail: { taskId: result.taskId, projectId: result.projectId, isImportant: result.isImportant },
      }));
      router.push("/");
      return;
    }
    if (!isOpenableUrl(result.href)) return;
    window.open(result.href, "_blank", "noopener,noreferrer");
    closeSearch();
  }

  function onInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    const total = results.length;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!total) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActiveIndex((Math.max(active, 0) + step + total) % total);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (active >= 0) activate(results[active]);
    }
  }

  function renderOption(result: SearchResult, index: number) {
    const PageIcon = result.kind === "page" ? pages.find((page) => page.href === result.href)?.icon : undefined;
    return (
      <div
        key={result.id}
        id={optionId(index)}
        className="global-search-option"
        role="option"
        aria-selected={index === active}
        onMouseMove={() => { if (index !== active) setActiveIndex(index); }}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => activate(result)}
      >
        <span className={`global-search-icon${result.kind === "task" && result.isImportant ? " important" : ""}`} aria-hidden="true">
          {result.kind === "page" ? (
            PageIcon ? <PageIcon size={16} /> : <Globe2 size={16} />
          ) : result.kind === "task" ? (
            result.isImportant ? <Star size={16} fill="currentColor" /> : <CheckCircle2 size={16} />
          ) : (
            <>
              <Globe2 size={16} />
              {/* Dynamic third-party favicons are intentionally not routed through Next Image. */}
              {result.iconUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img alt="" src={result.iconUrl} onError={(event) => { event.currentTarget.style.display = "none"; }} />
              )}
            </>
          )}
        </span>
        <span className="global-search-copy">
          <strong>{highlightMatch(result.title, query)}</strong>
          <small>{highlightMatch(result.detail, query)}</small>
        </span>
        {result.kind === "site" && <ExternalLink className="global-search-external" size={14} aria-hidden="true" />}
      </div>
    );
  }

  const trimmed = query.trim();
  const loadingOwnerData = isAdmin && siteState.status === "loading" && siteState.sites.length === 0 && siteState.tasks.length === 0;
  const announcement = loadingOwnerData ? "Loading tasks and websites…" : trimmed && !results.length ? "No results." : `${results.length} result${results.length === 1 ? "" : "s"}.`;

  return <>
    <button
      ref={triggerRef}
      className="search-control"
      type="button"
      onClick={openSearch}
      aria-label="Search"
      aria-haspopup="dialog"
      aria-keyshortcuts="Control+K Meta+K /"
      title="Search (Ctrl+K or ⌘K)"
    >
      <Search size={18} /><span>Search</span>
    </button>
    {open && <AccessibleDialog
      labelledBy={titleId}
      onClose={closeSearch}
      className="global-search-dialog"
      style={anchor ? { "--search-top": `${anchor.top}px`, "--search-right": `${anchor.right}px` } as CSSProperties : undefined}
    >
      <h2 id={titleId} className="global-search-sr">Search</h2>
      <div className="global-search-field">
        <Search size={16} aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-label={isAdmin ? "Search pages, tasks and websites" : "Search pages"}
          aria-autocomplete="list"
          aria-controls={listId}
          aria-expanded={results.length > 0}
          aria-activedescendant={active >= 0 ? optionId(active) : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder={isAdmin ? "Search pages, tasks and websites…" : "Search pages…"}
          value={query}
          onChange={(event) => { setQuery(event.target.value); setActiveIndex(0); }}
          onKeyDown={onInputKeyDown}
        />
        {query && <button type="button" onClick={() => { setQuery(""); setActiveIndex(0); inputRef.current?.focus(); }} aria-label="Clear search"><X size={14} /></button>}
      </div>
      <div id={listId} className="global-search-results" role="listbox" aria-label="Search results">
        {pageResults.length > 0 && <div role="group" aria-labelledby={`${baseId}-pages`}>
          <div id={`${baseId}-pages`} className="global-search-group">Pages</div>
          {pageResults.map((result, index) => renderOption(result, index))}
        </div>}
        {taskResults.length > 0 && <div role="group" aria-labelledby={`${baseId}-tasks`}>
          <div id={`${baseId}-tasks`} className="global-search-group">Tasks</div>
          {taskResults.map((result, index) => renderOption(result, pageResults.length + index))}
        </div>}
        {siteResults.length > 0 && <div role="group" aria-labelledby={`${baseId}-sites`}>
          <div id={`${baseId}-sites`} className="global-search-group">Websites</div>
          {siteResults.map((result, index) => renderOption(result, pageResults.length + taskResults.length + index))}
        </div>}
      </div>
      {trimmed && !results.length && !loadingOwnerData && <p className="global-search-message">No results for “{trimmed}”.</p>}
      {loadingOwnerData && <p className="global-search-message">Loading tasks and websites…</p>}
      {isAdmin && siteState.status === "error" && <p className="global-search-message global-search-error" role="alert">
        Tasks and websites could not be loaded. <button type="button" onClick={() => void loadOwnerData()}>Retry</button>
      </p>}
      {!authLoading && !isAdmin && <p className="global-search-message">Sign in as the site owner to search tasks and websites too.</p>}
      <p className="global-search-sr" role="status" aria-live="polite">{announcement}</p>
    </AccessibleDialog>}
  </>;
}
