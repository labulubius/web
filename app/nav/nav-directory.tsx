"use client";

import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  type Modifier,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { Compass, Plus } from "lucide-react";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OwnerGate } from "../owner-access";
import { useSiteAuth } from "../site-auth";
import { type Dialog, NavDialog } from "./nav-dialogs";
import { SiteCard, SortableCategoryRow } from "./nav-items";
import { visibleSites } from "./site-filter";
import { siteCategoryIds, type Category, type Site } from "./sites";

const restrictToViewport: Modifier = ({ draggingNodeRect, transform, windowRect }) => {
  if (!draggingNodeRect || !windowRect) return transform;

  const next = { ...transform };
  next.x = Math.min(
    Math.max(transform.x, windowRect.left - draggingNodeRect.left),
    windowRect.right - draggingNodeRect.right,
  );
  next.y = Math.min(
    Math.max(transform.y, windowRect.top - draggingNodeRect.top),
    windowRect.bottom - draggingNodeRect.bottom,
  );
  return next;
};

export function NavDirectory() {
  return <OwnerGate icon={<Compass size={32} />} title="Nav"><NavWorkspace /></OwnerGate>;
}

function NavWorkspace() {
  const { supabase, isAdmin } = useSiteAuth();
  const [categories, setCategories] = useState<Category[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [supportsMultiCategories, setSupportsMultiCategories] = useState(false);
  const [categoryId, setCategoryId] = useState("");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [editingSite, setEditingSite] = useState<Site | null>(null);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const blockSiteOpen = useRef(false);
  const hasLoadedCategories = useRef(false);
  const navQueue = useRef<Promise<void>>(Promise.resolve());
  // Keep taps and scrolling separate from sorting on touch screens.
  const [draggingCategory, setDraggingCategory] = useState(false);
  const [draggingSite, setDraggingSite] = useState(false);
  const categorySensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 3 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
  );
  const siteSensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 7 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
  );

  const loadDirectory = useCallback(async () => {
    const [categoryResult, siteResult, linkResult] = await Promise.all([
      supabase.from("navigator_categories").select("*").order("sort_order").order("name"),
      supabase.from("navigator_sites").select("*").order("sort_order").order("name"),
      supabase.from("navigator_site_categories").select("site_id, category_id, sort_order").order("sort_order"),
    ]);

    const error = categoryResult.error ?? siteResult.error;
    if (error) {
      setMessage(error.message.includes("navigator_") ? "Nav database has not been initialized yet." : error.message);
    } else {
      const availableCategories = (categoryResult.data ?? []) as Category[];
      const fallbackCategoryId = availableCategories[0]?.id ?? "";
      setCategories(availableCategories);
      if (!hasLoadedCategories.current) {
        hasLoadedCategories.current = true;
        let savedCategory: string | null = null;
        try {
          savedCategory = window.localStorage.getItem("site-nav-category");
        } catch {
          // Browser storage may be disabled.
        }
        setCategoryId(savedCategory && availableCategories.some((category) => category.id === savedCategory) ? savedCategory : fallbackCategoryId);
      } else {
        setCategoryId((current) => availableCategories.some((category) => category.id === current) ? current : fallbackCategoryId);
      }
      const linksBySite = new Map<string, { category_id: string; sort_order: number }[]>();
      const multiReady = !linkResult.error;
      setSupportsMultiCategories(multiReady);
      if (multiReady && Array.isArray(linkResult.data)) {
        for (const row of linkResult.data as { site_id: string; category_id: string; sort_order: number }[]) {
          const list = linksBySite.get(row.site_id) ?? [];
          list.push(row);
          linksBySite.set(row.site_id, list);
        }
      }
      setSites((siteResult.data ?? []).map((rawSite) => {
        const base = { ...rawSite, is_favorite: rawSite.is_favorite === true } as Site;
        const links = linksBySite.get(base.id);
        if (links && links.length > 0) {
          const category_ids = [...new Set(links.map((l) => l.category_id))];
          const category_sort_orders: Record<string, number> = {};
          for (const l of links) category_sort_orders[l.category_id] = l.sort_order;
          return { ...base, category_ids, category_sort_orders };
        }
        return { ...base, category_ids: [base.category_id], category_sort_orders: { [base.category_id]: base.sort_order } };
      }));
      setMessage("");
    }
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void loadDirectory(), 0);
    return () => window.clearTimeout(initialLoad);
  }, [loadDirectory]);

  useEffect(() => {
    if (!hasLoadedCategories.current) return;
    try {
      window.localStorage.setItem("site-nav-category", categoryId);
    } catch {
      // Category selection still works when browser storage is unavailable.
    }
  }, [categoryId, categories]);

  const filteredSites = useMemo(() => visibleSites(sites, categories, categoryId, ""), [categories, categoryId, sites]);

  const canReorderSites = isAdmin;

  function closeDialog() {
    setDialog(null);
    setEditingSite(null);
    setEditingCategory(null);
    setMessage("");
  }

  async function requestIconImport(method: "POST" | "DELETE", siteId: string, sourceUrl?: string | null) {
    const { data } = await supabase.auth.getSession();
    if (!data.session) throw new Error("Your administrator session has expired.");

    const response = await fetch("/api/nav/icon", {
      method,
      headers: {
        Authorization: `Bearer ${data.session.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ siteId, sourceUrl }),
    });
    if (!response.ok) {
      const result = await response.json().catch(() => null) as { error?: string } | null;
      throw new Error(result?.error ?? "Could not store the website icon.");
    }
  }

  async function handleSiteSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setMessage("");
    const form = new FormData(event.currentTarget);
    const iconSourceUrl = String(form.get("icon_url") ?? "").trim() || null;
    const selectedCategoryIds = [...new Set(form.getAll("category_ids").map((value) => String(value)).filter(Boolean))];
    if (selectedCategoryIds.length === 0) {
      setSaving(false);
      setMessage("Select at least one group.");
      return;
    }
    if (selectedCategoryIds.length > 1 && !supportsMultiCategories) {
      setSaving(false);
      setMessage("Please run the multi-group SQL migration in Supabase first to assign multiple groups.");
      return;
    }
    const primaryCategoryId = editingSite && selectedCategoryIds.includes(editingSite.category_id)
      ? editingSite.category_id
      : selectedCategoryIds[0];
    const values = {
      name: String(form.get("name") ?? "").trim(),
      url: String(form.get("url") ?? "").trim(),
      description: String(form.get("description") ?? "").trim(),
      category_id: primaryCategoryId,
    };
    const categorySiteCount = sites.filter((site) => siteCategoryIds(site).includes(primaryCategoryId)).length;
    const siteValues = editingSite && editingSite.category_id !== primaryCategoryId
      ? { ...values, sort_order: categorySiteCount }
      : values;
    const result = editingSite
      ? await supabase.from("navigator_sites").update(siteValues).eq("id", editingSite.id)
      : await supabase.from("navigator_sites").insert({ ...values, icon_url: null, sort_order: categorySiteCount }).select("id").single();
    if (result.error) {
      setSaving(false);
      setMessage(result.error.message);
      return;
    }

    const siteId = editingSite?.id ?? result.data?.id;
    if (siteId && supportsMultiCategories) {
      const existingIds = editingSite ? siteCategoryIds(editingSite) : [];
      const toAdd = selectedCategoryIds.filter((id) => !existingIds.includes(id));
      const toRemove = existingIds.filter((id) => !selectedCategoryIds.includes(id));
      if (toAdd.length > 0) {
        const rows = toAdd.map((catId) => ({
          site_id: siteId,
          category_id: catId,
          sort_order: sites.filter((site) => siteCategoryIds(site).includes(catId)).length,
        }));
        const addRes = await supabase.from("navigator_site_categories").upsert(rows, { onConflict: "site_id,category_id" });
        if (addRes.error) {
          setSaving(false);
          setMessage(addRes.error.message);
          return;
        }
      }
      if (toRemove.length > 0) {
        const delRes = await supabase.from("navigator_site_categories").delete().eq("site_id", siteId).in("category_id", toRemove);
        if (delRes.error) {
          setSaving(false);
          setMessage(delRes.error.message);
          return;
        }
      }
    }
    try {
      if (!siteId) throw new Error("The saved website ID was not returned.");
      await requestIconImport("POST", siteId, iconSourceUrl);
      setSaving(false);
      closeDialog();
      await loadDirectory();
    } catch (error) {
      setSaving(false);
      setMessage(`Website saved, but its icon could not be stored: ${error instanceof Error ? error.message : "Unknown error"}`);
    }
  }

  async function handleCategorySave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setMessage("");
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const values = { name };
    const result = editingCategory
      ? await supabase.from("navigator_categories").update(values).eq("id", editingCategory.id)
      : await supabase.from("navigator_categories").insert({ ...values, sort_order: categories.length });
    setSaving(false);
    if (result.error) setMessage(result.error.message);
    else {
      closeDialog();
      await loadDirectory();
    }
  }

  async function deleteSite(site: Site) {
    if (!window.confirm(`Delete “${site.name}”?`)) return;
    setSites((current) => current.filter((item) => item.id !== site.id));
    const run = navQueue.current.then(async () => {
      try {
        await requestIconImport("DELETE", site.id);
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Could not delete the website and its icon.");
        await loadDirectory();
      }
    });
    navQueue.current = run.catch(() => {});
    await run;
  }


  async function deleteCategory(category: Category) {
    const exclusiveSites = sites.filter((site) => {
      const ids = siteCategoryIds(site);
      return ids.length === 1 && ids[0] === category.id;
    });
    const sharedPrimarySites = sites.filter((site) => {
      const ids = siteCategoryIds(site);
      return site.category_id === category.id && ids.length > 1;
    });
    const siteLabel = exclusiveSites.length === 1 ? "website" : "websites";
    if (!window.confirm(`Delete the “${category.name}” group and its ${exclusiveSites.length} exclusive ${siteLabel}? Websites in other groups will be kept.`)) return;

    const exclusiveIds = new Set(exclusiveSites.map((site) => site.id));
    setCategories((current) => current.filter((item) => item.id !== category.id));
    setSites((current) => current
      .filter((site) => !exclusiveIds.has(site.id))
      .map((site) => {
        const remainingIds = siteCategoryIds(site).filter((id) => id !== category.id);
        return {
          ...site,
          category_id: site.category_id === category.id ? (remainingIds[0] ?? site.category_id) : site.category_id,
          category_ids: remainingIds,
        };
      }));
    if (categoryId === category.id) {
      setCategoryId(categories.find((item) => item.id !== category.id)?.id ?? "");
    }

    const run = navQueue.current.then(async () => {
      try {
        for (const site of sharedPrimarySites) {
          const nextPrimary = siteCategoryIds(site).find((id) => id !== category.id);
          if (nextPrimary) {
            const { error: moveError } = await supabase.from("navigator_sites").update({ category_id: nextPrimary }).eq("id", site.id);
            if (moveError) throw new Error(moveError.message);
          }
        }
        for (const site of exclusiveSites) await requestIconImport("DELETE", site.id);
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Could not delete all group websites and icons.");
        await loadDirectory();
        return;
      }

      const { error } = await supabase.from("navigator_categories").delete().eq("id", category.id);
      if (error) {
        setMessage(`Could not delete the group: ${error.message}`);
        await loadDirectory();
      }
    });
    navQueue.current = run.catch(() => {});
    await run;
  }

  async function handleCategoryDragEnd(event: DragEndEvent) {
    if (!event.over || event.active.id === event.over.id) return;
    const sourceIndex = categories.findIndex((category) => category.id === event.active.id);
    const targetIndex = categories.findIndex((category) => category.id === event.over?.id);
    if (sourceIndex < 0 || targetIndex < 0) return;
    const withOrder = arrayMove(categories, sourceIndex, targetIndex)
      .map((category, index) => ({ ...category, sort_order: index }));

    setCategories(withOrder);
    const run = navQueue.current.then(async () => {
      const results = await Promise.all(
        withOrder.map((category) => supabase.from("navigator_categories").update({ sort_order: category.sort_order }).eq("id", category.id)),
      );
      const error = results.find((result) => result.error)?.error;
      if (error) {
        setMessage(`Could not reorder groups: ${error.message}`);
        await loadDirectory();
      }
    });
    navQueue.current = run.catch(() => {});
    await run;
  }

  async function handleSiteDragEnd(event: DragEndEvent) {
    if (!canReorderSites || !event.over || event.active.id === event.over.id) return;
    const sourceIndex = filteredSites.findIndex((site) => site.id === event.active.id);
    const targetIndex = filteredSites.findIndex((site) => site.id === event.over?.id);
    if (sourceIndex < 0 || targetIndex < 0) return;

    const reordered = arrayMove(filteredSites, sourceIndex, targetIndex);
    const orderById = new Map(reordered.map((site, index) => [site.id, index]));

    setSites((current) => current.map((site) => {
      if (!orderById.has(site.id)) return site;
      const nextOrder = orderById.get(site.id)!;
      return {
        ...site,
        ...(site.category_id === categoryId ? { sort_order: nextOrder } : {}),
        category_sort_orders: { ...(site.category_sort_orders ?? {}), [categoryId]: nextOrder },
      };
    }));
    const run = navQueue.current.then(async () => {
      const results = await Promise.all(
        reordered.map((site, index) =>
          supportsMultiCategories
            ? supabase.from("navigator_site_categories").upsert({ site_id: site.id, category_id: categoryId, sort_order: index }, { onConflict: "site_id,category_id" })
            : supabase.from("navigator_sites").update({ sort_order: index }).eq("id", site.id)
        ),
      );
      const error = results.find((result) => result.error)?.error;
      if (error) {
        setMessage(`Could not reorder websites: ${error.message}`);
        await loadDirectory();
      }
    });
    navQueue.current = run.catch(() => {});
    await run;
  }

  function openNewSite() {
    setEditingSite(null);
    setMessage("");
    setDialog("site");
  }

  return (
    <div className="directory-view" data-dragging-category={draggingCategory ? "true" : undefined} data-dragging-site={draggingSite ? "true" : undefined}>
      <aside className="directory-sidebar" id="page-sidebar">
        <div className="sidebar-heading">
          <h2>Categories</h2>
          <button type="button" disabled={!isAdmin} onClick={() => { setEditingCategory(null); setDialog("category"); }} aria-label="Add group" title="Add group"><Plus size={14} /></button>
        </div>
        <nav aria-label="Website categories">
          <DndContext sensors={categorySensors} collisionDetection={closestCenter} onDragStart={() => { setDraggingCategory(true); if (typeof navigator !== "undefined") navigator.vibrate?.(12); }} onDragCancel={() => setDraggingCategory(false)} onDragEnd={(event) => { setDraggingCategory(false); void handleCategoryDragEnd(event); }}>
            <SortableContext items={categories.map((category) => category.id)} strategy={verticalListSortingStrategy}>
              {categories.map((category) => (
                <SortableCategoryRow
                  category={category}
                  active={categoryId === category.id}
                  isAdmin={isAdmin}
                  key={category.id}
                  onSelect={() => setCategoryId(category.id)}
                  onEdit={() => { setEditingCategory(category); setDialog("category"); }}
                  onDelete={() => void deleteCategory(category)}
                />
              ))}
            </SortableContext>
          </DndContext>
        </nav>
      </aside>

      <section className="directory-content">
        <header className="directory-header">
          <div><h1>{categories.find((item) => item.id === categoryId)?.name ?? "Nav"}</h1><p>{filteredSites.length} items</p></div>
          <div className="directory-tools">
            <button className="directory-action primary" type="button" onClick={openNewSite} disabled={!isAdmin || categories.length === 0} title={categories.length === 0 ? "Create a group first" : "Add website"}><Plus size={15} /> Website</button>
          </div>
        </header>

        {message && !dialog && <div className="directory-notice" role="status">{message}</div>}
        {loading ? (
          <div className="empty-state"><p>Loading navigator…</p></div>
        ) : filteredSites.length > 0 ? (
          <DndContext
            sensors={siteSensors}
            collisionDetection={closestCenter}
            modifiers={[restrictToViewport]}
            onDragStart={() => {
              blockSiteOpen.current = true;
              setDraggingSite(true);
              if (typeof navigator !== "undefined") navigator.vibrate?.(12);
            }}
            onDragCancel={() => {
              blockSiteOpen.current = true;
              setDraggingSite(false);
            }}
            onDragEnd={(event) => {
              setDraggingSite(false);
              void handleSiteDragEnd(event);
              blockSiteOpen.current = true;
            }}
          >
            <SortableContext items={filteredSites.map((site) => site.id)} strategy={rectSortingStrategy}>
              <div
                className="site-grid"
                onPointerDownCapture={() => { blockSiteOpen.current = false; }}
                onTouchStartCapture={() => { blockSiteOpen.current = false; }}
                onKeyDownCapture={() => { blockSiteOpen.current = false; }}
                onClickCapture={(event) => {
                  if (!blockSiteOpen.current || !(event.target instanceof Element) || !event.target.closest(".site-card-link")) return;
                  event.preventDefault();
                  event.stopPropagation();
                  blockSiteOpen.current = false;
                }}
              >
                {filteredSites.map((site) => (
                  <SiteCard
                    key={site.id}
                    site={site}
                    categoryLabel={siteCategoryIds(site).map((id) => categories.find((item) => item.id === id)?.name).filter(Boolean).join(" · ")}
                    isAdmin={isAdmin}
                    canReorder={canReorderSites}
                    onEdit={() => { setEditingSite(site); setMessage(""); setDialog("site"); }}
                    onDelete={() => void deleteSite(site)}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        ) : (
          <div className="empty-state">
            <Compass size={48} strokeWidth={1.2} />
            <h2>{sites.length === 0 ? "No websites yet" : "No items found"}</h2>
            <p>{isAdmin && sites.length === 0 ? "Create a group, then add your first website." : "Choose another category."}</p>
            {isAdmin && categories.length > 0 && sites.length === 0 && <button type="button" onClick={openNewSite}>Add website</button>}
          </div>
        )}
      </section>

      {dialog && (
        <NavDialog
          dialog={dialog}
          editingSite={editingSite}
          editingCategory={editingCategory}
          categories={categories}
          categoryId={categoryId}
          saving={saving}
          message={message}
          onClose={closeDialog}
          onSiteSave={handleSiteSave}
          onCategorySave={handleCategorySave}
        />
      )}
    </div>
  );
}
