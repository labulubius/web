"use client";

import { ChevronDown, X } from "lucide-react";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { AccessibleDialog } from "../accessible-dialog";
import { taskProjectIds, type PersonalTask, type TaskDraft, type TaskProject } from "./task-types";

export type TaskDialogValue = { task?: PersonalTask; defaults?: Partial<TaskDraft>; draft?: TaskDraft };

export function ProjectMultiSelect({
  projects,
  selectedIds,
  disabled,
  onToggle,
}: {
  projects: TaskProject[];
  selectedIds: string[];
  disabled: boolean;
  onToggle: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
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

  const selectedNames = projects
    .filter((project) => selectedIds.includes(project.id))
    .map((project) => project.name);
  const summary =
    selectedNames.length === 0
      ? "Select projects…"
      : selectedNames.length <= 2
        ? selectedNames.join(", ")
        : `${selectedNames.slice(0, 2).join(", ")} +${selectedNames.length - 2}`;

  return (
    <div className="task-multiselect" ref={containerRef}>
      <span className="task-multiselect-label">Projects</span>
      {selectedIds.map((id) => (
        <input key={id} type="hidden" name="projectIds" value={id} />
      ))}
      <button
        type="button"
        className={`task-multiselect-trigger${open ? " open" : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        title={selectedNames.join(", ") || "Select projects"}
      >
        <span>{summary}</span>
        <ChevronDown size={15} />
      </button>
      {open && (
        <div className="task-multiselect-menu" role="listbox" aria-multiselectable="true">
          {projects.length === 0 ? (
            <p className="task-multiselect-empty">No projects yet</p>
          ) : (
            projects.map((project) => {
              const checked = selectedIds.includes(project.id);
              return (
                <label key={project.id} className={`task-multiselect-option${checked ? " checked" : ""}`}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={disabled}
                    onChange={(event) => { event.stopPropagation(); onToggle(project.id); }}
                  />
                  <span>{project.name}</span>
                </label>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

export function TaskDialog({ value, projects, busy, error, onClose, onDraftChange, onSave }: {
  value: TaskDialogValue;
  error?: string;
  projects: TaskProject[];
  busy: boolean;
  onClose: () => void;
  onDraftChange?: (draft: TaskDraft) => void;
  onSave: (draft: TaskDraft) => Promise<void>;
}) {
  const titleInput = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // Let AccessibleDialog capture the trigger before moving focus into the form.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => titleInput.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, []);
  const task = value.task;
  const initial = useMemo<TaskDraft>(() => {
    const initialProjectIds = value.draft
      ? taskProjectIds({ projectId: value.draft.projectId, projectIds: value.draft.projectIds })
      : task
        ? taskProjectIds(task)
        : taskProjectIds({ projectId: value.defaults?.projectId ?? null, projectIds: value.defaults?.projectIds });
    return {
      title: value.draft?.title ?? task?.title ?? value.defaults?.title ?? "",
      description: value.draft?.description ?? task?.description ?? value.defaults?.description ?? "",
      projectId: initialProjectIds[0] ?? null,
      projectIds: initialProjectIds,
      startDate: value.draft ? value.draft.startDate : task?.startDate ?? value.defaults?.startDate ?? null,
      endDate: value.draft ? value.draft.endDate : task?.endDate ?? value.defaults?.endDate ?? null,
    };
  }, [task, value.defaults, value.draft]);
  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>(initial.projectIds ?? []);
  const hasDistinctRange = Boolean(initial.startDate && initial.endDate && initial.startDate !== initial.endDate);
  const singleInitialDate = initial.endDate ?? initial.startDate ?? "";
  const [rangeMode, setRangeMode] = useState<boolean>(hasDistinctRange);
  const [startDate, setStartDate] = useState<string>(hasDistinctRange ? (initial.startDate ?? "") : singleInitialDate);
  const [endDate, setEndDate] = useState<string>(hasDistinctRange ? (initial.endDate ?? "") : singleInitialDate);

  function readDraft(
    formElement: HTMLFormElement,
    overrides?: { projectIds?: string[]; rangeMode?: boolean; startDate?: string; endDate?: string },
  ): TaskDraft {
    const form = new FormData(formElement);
    let projectIds: string[];
    if (overrides?.projectIds !== undefined) {
      projectIds = overrides.projectIds;
    } else {
      const fromAll = typeof form.getAll === "function"
        ? form.getAll("projectIds").map((item) => String(item)).filter(Boolean)
        : [];
      const fallback = String(form.get("projectId") ?? "") || null;
      projectIds = fromAll.length > 0 ? [...new Set(fromAll)] : fallback ? [fallback] : [];
    }
    const projectId = projectIds[0] ?? null;
    const isRange = overrides?.rangeMode ?? rangeMode;
    let enteredStart: string | null;
    let enteredEnd: string | null;
    if (isRange) {
      enteredStart = (overrides?.startDate !== undefined ? overrides.startDate : String(form.get("startDate") ?? "")) || null;
      enteredEnd = (overrides?.endDate !== undefined ? overrides.endDate : String(form.get("endDate") ?? "")) || null;
    } else {
      const single = (overrides?.startDate !== undefined ? overrides.startDate : String(form.get("date") ?? "")) || null;
      enteredStart = single;
      enteredEnd = single;
    }
    return {
      title: String(form.get("title") ?? ""),
      description: String(form.get("description") ?? ""),
      projectId,
      projectIds,
      startDate: enteredStart,
      endDate: enteredEnd,
    };
  }

  useEffect(() => { onDraftChange?.(initial); }, [initial, onDraftChange]);

  function toggleProject(id: string) {
    const nextIds = selectedProjectIds.includes(id)
      ? selectedProjectIds.filter((item) => item !== id)
      : [...selectedProjectIds, id];
    setSelectedProjectIds(nextIds);
    if (formRef.current) onDraftChange?.(readDraft(formRef.current, { projectIds: nextIds }));
  }

  function updateSingleDate(next: string) {
    setStartDate(next);
    setEndDate(next);
    if (formRef.current) onDraftChange?.(readDraft(formRef.current, { rangeMode: false, startDate: next, endDate: next }));
  }

  function updateRangeDates(nextStart: string, nextEnd: string) {
    setStartDate(nextStart);
    setEndDate(nextEnd);
    if (formRef.current) onDraftChange?.(readDraft(formRef.current, { rangeMode: true, startDate: nextStart, endDate: nextEnd }));
  }

  function switchToRange() {
    const nextStart = startDate;
    const nextEnd = "";
    setRangeMode(true);
    setEndDate(nextEnd);
    if (formRef.current) onDraftChange?.(readDraft(formRef.current, { rangeMode: true, startDate: nextStart, endDate: nextEnd }));
  }

  function switchToSingleDay() {
    const collapsed = startDate || endDate;
    setRangeMode(false);
    setStartDate(collapsed);
    setEndDate(collapsed);
    if (formRef.current) onDraftChange?.(readDraft(formRef.current, { rangeMode: false, startDate: collapsed, endDate: collapsed }));
  }

  function changeDraft(event: FormEvent<HTMLFormElement>) {
    onDraftChange?.(readDraft(event.currentTarget));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await onSave(readDraft(event.currentTarget));
  }

  return <AccessibleDialog labelledBy="task-dialog-title" busy={busy} onClose={onClose} className="task-dialog">
    <header><h2 id="task-dialog-title">{task ? "Task details" : "New task"}</h2><button type="button" disabled={busy} onClick={onClose} aria-label="Close"><X size={17} /></button></header>
    <form ref={formRef} onChange={changeDraft} onInput={changeDraft} onSubmit={(event) => void submit(event)}>
      <div className="task-form-primary">
        <label>Title<input ref={titleInput} name="title" defaultValue={initial.title} maxLength={200} required /></label>
        <ProjectMultiSelect
          projects={projects}
          selectedIds={selectedProjectIds}
          disabled={busy}
          onToggle={toggleProject}
        />
      </div>
      <label>Description<textarea name="description" maxLength={300} rows={5} defaultValue={initial.description} /></label>
      {rangeMode ? <div className="task-date-section">
        <div className="task-date-header">
          <span>Date range</span>
          <button type="button" className="task-date-toggle" disabled={busy} onClick={switchToSingleDay}>Single day</button>
        </div>
        <div className="task-form-row">
          <label>Start date<input name="startDate" type="date" value={startDate} disabled={busy} onChange={(event) => updateRangeDates(event.target.value, endDate)} /></label>
          <label>Due date<input name="endDate" type="date" value={endDate} min={startDate || undefined} disabled={busy} onChange={(event) => updateRangeDates(startDate, event.target.value)} /></label>
        </div>
      </div> : <div className="task-date-section">
        <div className="task-date-header">
          <label htmlFor="task-single-date">Date</label>
          <button type="button" className="task-date-toggle" disabled={busy} onClick={switchToRange}>+ Date range</button>
        </div>
        <input id="task-single-date" name="date" type="date" value={startDate} disabled={busy} onChange={(event) => updateSingleDate(event.target.value)} />
      </div>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <footer className="task-dialog-footer">
        <span className="task-dialog-spacer" />
        <button type="button" disabled={busy} onClick={onClose}>Cancel</button><button className="primary" type="submit" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      </footer>
    </form>
  </AccessibleDialog>;
}

export function ProjectDialog({ project, busy, onClose, onSave }: {
  project?: TaskProject;
  busy: boolean;
  onClose: () => void;
  onSave: (name: string) => Promise<void>;
}) {
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await onSave(String(new FormData(event.currentTarget).get("name") ?? ""));
  }
  return <AccessibleDialog labelledBy="project-dialog-title" busy={busy} onClose={onClose}>
    <header><h2 id="project-dialog-title">{project ? "Edit project" : "New project"}</h2><button type="button" disabled={busy} onClick={onClose} aria-label="Close"><X size={17} /></button></header>
    <form onSubmit={(event) => void submit(event)}>
      <label>Project name<input name="name" defaultValue={project?.name ?? ""} maxLength={80} required autoFocus /></label>
      <footer><span className="task-dialog-spacer" /><button type="button" disabled={busy} onClick={onClose}>Cancel</button><button className="primary" type="submit" disabled={busy}>{busy ? "Saving…" : "Save"}</button></footer>
    </form>
  </AccessibleDialog>;
}
