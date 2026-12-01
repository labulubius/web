"use client";

import { ArrowLeft, FileCode2, Folder, GitBranch, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { agentApiJson } from "./api";
import styles from "./agents.module.css";
import type { GatewayHealth, GitInfo, SessionMeta, TreeItem } from "./types";

export function InspectorPanel({
  cwd,
  activeSession,
  health,
  requestedFile,
  onClearRequestedFile,
}: {
  cwd: string;
  activeSession: SessionMeta | null;
  health: GatewayHealth | null;
  requestedFile: string | null;
  onClearRequestedFile: () => void;
}) {
  const [tab, setTab] = useState<"files" | "git" | "runtime">("files");
  const [rel, setRel] = useState("");
  const [items, setItems] = useState<TreeItem[]>([]);
  const [preview, setPreview] = useState<{ path: string; content: string; size: number } | null>(null);
  const [gitInfo, setGitInfo] = useState<GitInfo | null>(null);
  const [selectedDiffFile, setSelectedDiffFile] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadTree = useCallback(async (targetRel: string) => {
    if (!cwd) return;
    setLoading(true);
    setError(null);
    try {
      const data = await agentApiJson<{ items: TreeItem[] }>(
        `/api/agents/workspace?action=tree&cwd=${encodeURIComponent(cwd)}&rel=${encodeURIComponent(targetRel)}`
      );
      setItems(data.items);
      setRel(targetRel);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to list files");
    } finally {
      setLoading(false);
    }
  }, [cwd]);

  const openFile = useCallback(async (filePath: string) => {
    if (!cwd) return;
    setTab("files");
    setLoading(true);
    setError(null);
    try {
      const data = await agentApiJson<{ path: string; content: string; size: number }>(
        `/api/agents/workspace?action=file&cwd=${encodeURIComponent(cwd)}&rel=${encodeURIComponent(filePath)}`
      );
      setPreview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Cannot preview file");
    } finally {
      setLoading(false);
    }
  }, [cwd]);

  const loadGit = useCallback(async (file = "") => {
    if (!cwd) return;
    setLoading(true);
    setError(null);
    try {
      const data = await agentApiJson<GitInfo>(
        `/api/agents/workspace?action=git&cwd=${encodeURIComponent(cwd)}&file=${encodeURIComponent(file)}`
      );
      setGitInfo(data);
      setSelectedDiffFile(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to inspect git");
    } finally {
      setLoading(false);
    }
  }, [cwd]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setPreview(null);
      setRel("");
      if (tab === "files") void loadTree("");
      if (tab === "git") void loadGit("");
    }, 0);
    return () => window.clearTimeout(t);
  }, [cwd, tab, loadTree, loadGit]);

  useEffect(() => {
    if (!requestedFile) return;
    const t = window.setTimeout(() => {
      void openFile(requestedFile);
      onClearRequestedFile();
    }, 0);
    return () => window.clearTimeout(t);
  }, [requestedFile, openFile, onClearRequestedFile]);

  return (
    <aside className={styles.inspector} aria-label="Workspace inspector">
      <div className={styles.inspectorTabs}>
        <button
          type="button"
          className={`${styles.inspectorTab} ${tab === "files" ? styles.inspectorTabActive : ""}`}
          onClick={() => setTab("files")}
        >
          Files
        </button>
        <button
          type="button"
          className={`${styles.inspectorTab} ${tab === "git" ? styles.inspectorTabActive : ""}`}
          onClick={() => setTab("git")}
        >
          Git Diff
        </button>
        <button
          type="button"
          className={`${styles.inspectorTab} ${tab === "runtime" ? styles.inspectorTabActive : ""}`}
          onClick={() => setTab("runtime")}
        >
          Runtime
        </button>
      </div>

      <div className={styles.inspectorBody}>
        {error && <div className={styles.errorBanner}>{error}</div>}

        {tab === "files" && (
          preview ? (
            <div className={styles.filePreviewBox}>
              <div className={styles.filePreviewHead}>
                <button
                  type="button"
                  className={styles.iconActionBtn}
                  onClick={() => setPreview(null)}
                >
                  <ArrowLeft size={12} />
                  <span>Back</span>
                </button>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{preview.path}</span>
              </div>
              <pre className={styles.filePreviewCode}>
                <code>{preview.content}</code>
              </pre>
            </div>
          ) : (
            <div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
                <span className={styles.cwdLabel}>{rel || "."}</span>
                <div style={{ display: "flex", gap: 4 }}>
                  {rel && (
                    <button
                      type="button"
                      className={styles.iconActionBtn}
                      onClick={() => {
                        const parent = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
                        void loadTree(parent);
                      }}
                    >
                      ..
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.iconActionBtn}
                    onClick={() => void loadTree(rel)}
                    disabled={loading}
                    title="Refresh files"
                  >
                    <RefreshCw size={12} />
                  </button>
                </div>
              </div>
              {items.map((item) => (
                <button
                  key={item.path}
                  type="button"
                  className={styles.treeRow}
                  onClick={() => (item.kind === "dir" ? void loadTree(item.path) : void openFile(item.path))}
                >
                  {item.kind === "dir" ? <Folder size={14} /> : <FileCode2 size={14} />}
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {item.name}
                  </span>
                </button>
              ))}
              {!loading && items.length === 0 && (
                <p style={{ color: "var(--text-muted)", fontSize: 12 }}>Empty directory.</p>
              )}
            </div>
          )
        )}

        {tab === "git" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span className={styles.onlineBadge}>
                <GitBranch size={13} />
                <strong>{gitInfo?.branch || "Not a git repo"}</strong>
              </span>
              <button
                type="button"
                className={styles.iconActionBtn}
                onClick={() => void loadGit(selectedDiffFile)}
                disabled={loading}
              >
                <RefreshCw size={12} />
              </button>
            </div>
            {gitInfo?.isGitRepo && (
              <>
                <div>
                  {gitInfo.files.length === 0 ? (
                    <p style={{ color: "var(--text-muted)", fontSize: 12, margin: "4px 0" }}>
                      Working tree clean.
                    </p>
                  ) : (
                    gitInfo.files.map((f) => (
                      <button
                        key={f.path}
                        type="button"
                        className={styles.treeRow}
                        onClick={() => void loadGit(f.path)}
                      >
                        <strong style={{ color: "var(--accent)", width: 20 }}>{f.status}</strong>
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {f.path}
                        </span>
                      </button>
                    ))
                  )}
                </div>
                {gitInfo.diff && (
                  <div className={styles.diffView}>
                    {gitInfo.diff.split("\n").map((line, i) => {
                      const cls = line.startsWith("+") && !line.startsWith("+++")
                        ? styles.diffAdd
                        : line.startsWith("-") && !line.startsWith("---")
                          ? styles.diffDel
                          : line.startsWith("@@")
                            ? styles.diffHunk
                            : "";
                      return (
                        <div key={i} className={cls} style={{ whiteSpace: "pre" }}>
                          {line || " "}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {tab === "runtime" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div>
              <div className={styles.sessionGroupLabel}>Mac mini Gateway</div>
              <div style={{ padding: "4px 8px", fontSize: 12 }}>
                <div>Host: <strong>{health?.host || "Offline"}</strong></div>
                <div>Active Runs: <strong>{health?.activeRuns ?? 0}</strong></div>
                <div>Active Terminals: <strong>{health?.activeTerminals ?? 0}</strong></div>
              </div>
            </div>
            <div>
              <div className={styles.sessionGroupLabel}>Installed Engines</div>
              {(health?.agents || []).map((a) => (
                <div key={a.id} style={{ padding: "5px 8px", borderBottom: "1px solid var(--separator)" }}>
                  <div style={{ fontWeight: 600 }}>{a.label}</div>
                  <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                    {a.available ? a.version : "Not installed"}
                  </div>
                </div>
              ))}
            </div>
            {activeSession && (
              <div>
                <div className={styles.sessionGroupLabel}>Active Session</div>
                <div style={{ padding: "4px 8px", fontSize: 11.5, fontFamily: "var(--font-mono), monospace", wordBreak: "break-all" }}>
                  <div>ID: {activeSession.id}</div>
                  <div>Native: {activeSession.nativeSessionId || "(new)"}</div>
                  <div>CWD: {activeSession.cwd}</div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
