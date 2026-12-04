"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Folder, Globe2, LayoutGrid, Pencil, Trash2 } from "lucide-react";
import type { Category, Site } from "./sites";

export function SortableCategoryRow({
  category,
  active,
  isAdmin,
  onSelect,
  onEdit,
  onDelete,
}: {
  category: Category;
  active: boolean;
  isAdmin: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: category.id,
    disabled: !isAdmin,
  });

  return (
    <div
      className={`category-row${isAdmin ? " reorderable" : ""}${isDragging ? " dragging" : ""}`}
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition, zIndex: isDragging ? 2 : undefined }}
    >
      <button
        className={active ? "active" : ""}
        onClick={onSelect}
        onContextMenu={(event) => { if (isAdmin) event.preventDefault(); }}
        type="button"
        {...(isAdmin ? attributes : {})}
        {...(isAdmin ? listeners : {})}
      >
        {isAdmin ? <Folder size={16} /> : <LayoutGrid size={16} />}<span>{category.name}</span>
      </button>
      <span className="category-actions" onMouseDown={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()} onTouchStart={(event) => event.stopPropagation()}>
        <button type="button" disabled={!isAdmin} onClick={onEdit} aria-label={`Edit ${category.name}`}><Pencil size={12} /></button>
        <button type="button" disabled={!isAdmin} onClick={onDelete} aria-label={`Delete ${category.name}`}><Trash2 size={12} /></button>
      </span>
    </div>
  );
}

export function SiteCard({
  site,
  categoryLabel,
  isAdmin,
  canReorder,
  onEdit,
  onDelete,
}: {
  site: Site;
  categoryLabel: string;
  isAdmin: boolean;
  canReorder: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const icon = site.icon_url;
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: site.id,
    disabled: !canReorder,
  });

  return (
    <article
      className={`site-card${isAdmin ? " admin" : ""}${canReorder ? " reorderable" : ""}${isDragging ? " dragging" : ""}`}
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition, zIndex: isDragging ? 2 : undefined }}
      onContextMenu={(event) => { if (canReorder) event.preventDefault(); }}
      {...(canReorder ? listeners : {})}
    >
      <a
        className="site-card-link"
        draggable={false}
        href={site.url}
        target="_blank"
        rel="noopener noreferrer"
      >
        <div className="site-card-body">
          <span className="site-logo">
            <Globe2 className="site-logo-fallback" size={40} strokeWidth={1.35} aria-hidden="true" />
            {/* Dynamic third-party favicons are intentionally not routed through Next Image. */}
            {icon && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                alt=""
                draggable={false}
                src={icon}
                onLoad={(event) => { event.currentTarget.style.display = ""; }}
                onError={(event) => { event.currentTarget.style.display = "none"; }}
              />
            )}
          </span>
          <span className="site-card-copy">
            <strong>{site.name}</strong>
            <small>{site.description || site.url}</small>
            <em>{categoryLabel || "Uncategorized"}</em>
          </span>
        </div>
      </a>
      <span className="site-card-actions" onClick={(event) => event.stopPropagation()} onMouseDown={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()} onTouchStart={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
        <button type="button" disabled={!isAdmin} onClick={onEdit} aria-label={`Edit ${site.name}`} title="Edit website"><Pencil size={14} /></button>
        <button type="button" disabled={!isAdmin} onClick={onDelete} aria-label={`Delete ${site.name}`} title="Delete website"><Trash2 size={14} /></button>
      </span>
    </article>
  );
}
