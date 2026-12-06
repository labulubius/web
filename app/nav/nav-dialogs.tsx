"use client";

import { ChevronDown, X } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { AccessibleDialog } from "../accessible-dialog";
import { siteCategoryIds, type Category, type Site } from "./sites";

export type Dialog = "site" | "category" | null;

function GroupMultiSelect({
  categories,
  initialSelectedIds,
  disabled,
}: {
  categories: Category[];
  initialSelectedIds: string[];
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>(initialSelectedIds);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  function toggleCategory(id: string) {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    );
  }

  const selectedNames = categories
    .filter((category) => selectedIds.includes(category.id))
    .map((category) => category.name);
  const summary =
    selectedNames.length === 0
      ? "Select groups…"
      : selectedNames.length <= 2
        ? selectedNames.join(", ")
        : `${selectedNames.slice(0, 2).join(", ")} +${selectedNames.length - 2}`;

  return (
    <div className="nav-multiselect" ref={containerRef}>
      <span className="nav-multiselect-label">Groups</span>
      {selectedIds.map((id) => (
        <input key={id} type="hidden" name="category_ids" value={id} />
      ))}
      <button
        type="button"
        className={`nav-multiselect-trigger${open ? " open" : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => { if (!disabled) setOpen((current) => !current); }}
        title={selectedNames.join(", ") || "Select groups"}
      >
        <span>{summary}</span>
        <ChevronDown size={15} />
      </button>
      {open && (
        <div className="nav-multiselect-menu" role="listbox" aria-multiselectable="true">
          {categories.map((category) => {
            const checked = selectedIds.includes(category.id);
            return (
              <label key={category.id} className={`nav-multiselect-option${checked ? " checked" : ""}`}>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled}
                  onChange={() => toggleCategory(category.id)}
                />
                <span>{category.name}</span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function NavDialog({
  dialog,
  editingSite,
  editingCategory,
  categories,
  categoryId,
  saving,
  message,
  onClose,
  onSiteSave,
  onCategorySave,
}: {
  dialog: Exclude<Dialog, null>;
  editingSite: Site | null;
  editingCategory: Category | null;
  categories: Category[];
  categoryId: string;
  saving: boolean;
  message: string;
  onClose: () => void;
  onSiteSave: (event: FormEvent<HTMLFormElement>) => void;
  onCategorySave: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const defaultSelectedIds = editingSite
    ? siteCategoryIds(editingSite)
    : [!categoryId ? categories[0]?.id : categoryId].filter((id): id is string => Boolean(id));

  return (
    <AccessibleDialog labelledBy="dialog-title" busy={saving} onClose={onClose}>
      <header>
        <h2 id="dialog-title">{dialog === "site" ? `${editingSite ? "Edit" : "Add"} website` : `${editingCategory ? "Edit" : "Add"} group`}</h2>
        <button type="button" disabled={saving} onClick={onClose} aria-label="Close"><X size={17} /></button>
      </header>

      {dialog === "category" && (
        <form onSubmit={onCategorySave}>
          <label>Group name<input name="name" defaultValue={editingCategory?.name ?? ""} maxLength={60} autoFocus required /></label>
          {message && <p className="form-error" role="alert">{message}</p>}
          <footer><button type="button" disabled={saving} onClick={onClose}>Cancel</button><button className="primary" type="submit" disabled={saving}>{saving ? "Saving…" : "Save"}</button></footer>
        </form>
      )}

      {dialog === "site" && (
        <form onSubmit={onSiteSave}>
          <div className="form-grid">
            <label>Website name<input name="name" defaultValue={editingSite?.name ?? ""} maxLength={100} autoFocus required /></label>
            <GroupMultiSelect
              key={editingSite?.id ?? `new-${categoryId}`}
              categories={categories}
              initialSelectedIds={defaultSelectedIds}
              disabled={saving}
            />
          </div>
          <label>Website URL<input name="url" type="url" placeholder="https://example.com" defaultValue={editingSite?.url ?? ""} required /></label>
          <label>Description<textarea name="description" maxLength={300} rows={5} defaultValue={editingSite?.description ?? ""} /></label>
          <label>Custom icon source URL <small>(optional)</small><input name="icon_url" type="url" placeholder="Leave blank to find the website favicon automatically" /></label>
          {message && <p className="form-error" role="alert">{message}</p>}
          <footer><button type="button" disabled={saving} onClick={onClose}>Cancel</button><button className="primary" type="submit" disabled={saving}>{saving ? "Saving…" : "Save website"}</button></footer>
        </form>
      )}
    </AccessibleDialog>
  );
}
