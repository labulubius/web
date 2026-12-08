"use client";

import { ChevronDown, Plus } from "lucide-react";
import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from "react";
import { ProjectMultiSelect } from "./task-dialogs";
import { type TaskDraft, type TaskProject } from "./task-types";

export function TaskComposer({
  heading,
  taskCount,
  projects,
  selectedProject,
  onCreate,
}: {
  heading: string;
  taskCount: number;
  projects: TaskProject[];
  selectedProject: TaskProject | null;
  onCreate: (draft: TaskDraft) => Promise<boolean>;
}) {
  const composerRef = useRef<HTMLFormElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [customProjectIds, setCustomProjectIds] = useState<string[] | null>(null);
  const [rangeMode, setRangeMode] = useState(false);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const defaultProjectIds = selectedProject ? [selectedProject.id] : [];
  const activeProjectIds = customProjectIds ?? defaultProjectIds;
  const validProjectIds = activeProjectIds.filter((id) => projects.some((project) => project.id === id));

  function resetComposer(collapse: boolean) {
    setTitle("");
    setDescription("");
    setCustomProjectIds(null);
    setRangeMode(false);
    setStartDate("");
    setEndDate("");
    if (collapse) setExpanded(false);
  }

  function toggleProject(id: string) {
    const next = validProjectIds.includes(id)
      ? validProjectIds.filter((item) => item !== id)
      : [...validProjectIds, id];
    setCustomProjectIds(next);
  }

  function updateSingleDate(next: string) {
    setStartDate(next);
    setEndDate(next);
  }

  function switchToRange() {
    setRangeMode(true);
    setEndDate("");
  }

  function switchToSingleDay() {
    const collapsed = startDate || endDate;
    setRangeMode(false);
    setStartDate(collapsed);
    setEndDate(collapsed);
  }

  useEffect(() => {
    if (!expanded) return;
    const onPointerDown = (event: MouseEvent) => {
      if (event.target instanceof Node && !composerRef.current?.contains(event.target)) {
        setExpanded(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [expanded]);

  function toggleExpanded() {
    setExpanded((current) => !current);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key === "Escape" && expanded) {
      event.preventDefault();
      setExpanded(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      if (!expanded) setExpanded(true);
      titleInputRef.current?.focus();
      return;
    }
    const projectIds = validProjectIds;
    const draft: TaskDraft = {
      title: trimmedTitle,
      description: description.trim(),
      projectId: projectIds[0] ?? null,
      projectIds,
      startDate: startDate || null,
      endDate: rangeMode ? (endDate || null) : (startDate || null),
    };
    const ok = await onCreate(draft);
    if (ok) {
      resetComposer(true);
    }
  }

  return (
    <header className={`task-header${expanded ? " expanded" : ""}`}>
      <form
        ref={composerRef}
        className="task-composer"
        onSubmit={(event) => void handleSubmit(event)}
        onKeyDown={handleKeyDown}
      >
        <div className="task-header-row">
          <div className="task-header-title">
            <h1>{heading}</h1>
            <p>{taskCount} {taskCount === 1 ? "task" : "tasks"}</p>
          </div>
          <div className="task-header-tools task-quick-add">
            <label className="sr-only" htmlFor="quick-task-title">Quick add task</label>
            <input
              ref={titleInputRef}
              id="quick-task-title"
              name="title"
              maxLength={200}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={selectedProject ? `Quick add to ${selectedProject.name}…` : "Quick add task…"}
              autoComplete="off"
            />
            <button
              type="button"
              className={`task-header-action task-quick-expand${expanded ? " expanded" : ""}`}
              aria-expanded={expanded}
              aria-controls="task-composer-details"
              aria-label={expanded ? "Hide task options" : "Expand task options"}
              title={expanded ? "Hide options" : "More options"}
              onClick={toggleExpanded}
            >
              <ChevronDown size={15} />
            </button>
            <button className="task-header-action primary" type="submit" title="Add task">
              <Plus size={15} /> Task
            </button>
          </div>
        </div>

        {expanded && (
          <div id="task-composer-details" className="task-composer-details">
            <label className="task-composer-field">
              <span>Description</span>
              <textarea
                name="description"
                maxLength={300}
                rows={3}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Add notes or details…"
              />
            </label>
            <div className="task-composer-meta">
              {rangeMode ? (
                <div className="task-date-section">
                  <div className="task-date-header">
                    <span>Date range</span>
                    <button type="button" className="task-date-toggle" onClick={switchToSingleDay}>
                      Single day
                    </button>
                  </div>
                  <div className="task-form-row">
                    <label className="task-composer-field">
                      <span>Start date</span>
                      <input
                        name="startDate"
                        type="date"
                        value={startDate}
                        onChange={(event) => setStartDate(event.target.value)}
                      />
                    </label>
                    <label className="task-composer-field">
                      <span>Due date</span>
                      <input
                        name="endDate"
                        type="date"
                        value={endDate}
                        min={startDate || undefined}
                        onChange={(event) => setEndDate(event.target.value)}
                      />
                    </label>
                  </div>
                </div>
              ) : (
                <div className="task-date-section">
                  <div className="task-date-header">
                    <label htmlFor="composer-single-date">Date</label>
                    <button type="button" className="task-date-toggle" onClick={switchToRange}>
                      + Date range
                    </button>
                  </div>
                  <input
                    id="composer-single-date"
                    name="date"
                    type="date"
                    value={startDate}
                    onChange={(event) => updateSingleDate(event.target.value)}
                  />
                </div>
              )}
              <ProjectMultiSelect
                projects={projects}
                selectedIds={validProjectIds}
                disabled={false}
                onToggle={toggleProject}
              />
            </div>
            <div className="task-composer-footer">
              <button type="button" className="task-header-action" onClick={() => resetComposer(true)}>
                Cancel
              </button>
              <button className="task-header-action primary" type="submit">
                <Plus size={15} /> Add task
              </button>
            </div>
          </div>
        )}
      </form>
    </header>
  );
}
