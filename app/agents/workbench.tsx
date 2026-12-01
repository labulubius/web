"use client";

import {
  Bot,
  Columns2,
  Monitor,
  PanelRight,
  Plug,
  Plus,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AccessibleDialog } from "@/app/accessible-dialog";
import { AgentPane } from "./agent-pane";
import { DesktopPane } from "./desktop-pane";
import { agentApiJson } from "./api";
import styles from "./agents.module.css";
import { InspectorPanel } from "./inspector-panel";
import { McpDialog } from "./mcp-dialog";
import { TerminalDrawer } from "./terminal-drawer";
import type {
  AgentId,
  GatewayHealth,
  SessionDetail,
  SessionMeta,
  WorkspaceRoot,
} from "./types";

export function AgentWorkbench() {
  const [health, setHealth] = useState<GatewayHealth | null>(null);
  const [sessions, setSessions] = useState<SessionMeta[]>([]);
  const [roots, setRoots] = useState<WorkspaceRoot[]>([]);
  const [search, setSearch] = useState("");
  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<string | null>(null);
  const [splitTab, setSplitTab] = useState<string | null>(null);
  const [showInspector, setShowInspector] = useState(true);
  const [showTerminal, setShowTerminal] = useState(false);
  const [desktopMode, setDesktopMode] = useState<"off" | "split" | "full">("off");
  const [terminalCmd, setTerminalCmd] = useState<string | null>(null);
  const [requestedFile, setRequestedFile] = useState<string | null>(null);
  const [mcpAgent, setMcpAgent] = useState<AgentId | null>(null);
  const [showNewDialog, setShowNewDialog] = useState(false);

  // New session form
  const [newAgent, setNewAgent] = useState<AgentId>("claude");
  const [newCwd, setNewCwd] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    try {
      const [h, s, r] = await Promise.all([
        agentApiJson<GatewayHealth>("/api/agents/health"),
        agentApiJson<{ sessions: SessionMeta[] }>("/api/agents/sessions"),
        agentApiJson<{ roots: WorkspaceRoot[] }>("/api/agents/workspace?action=roots"),
      ]);
      setHealth(h);
      setSessions(s.sessions);
      setRoots(r.roots);
      setBannerError(null);
      if (r.roots.length > 0 && !newCwd) {
        setNewCwd(r.roots[0].path);
      }
      if (s.sessions.length > 0) {
        setOpenTabs((prev) => (prev.length > 0 ? prev : [s.sessions[0].id]));
        setActiveTab((prev) => prev || s.sessions[0].id);
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Mac mini gateway unreachable");
    }
  }, [newCwd]);

  useEffect(() => {
    const t = window.setTimeout(() => void refreshAll(), 0);
    return () => window.clearTimeout(t);
  }, [refreshAll]);

  // Ctrl+` toggles terminal drawer
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "`") {
        e.preventDefault();
        setShowTerminal((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeTab) || null,
    [sessions, activeTab]
  );

  const activeCwd = activeSession?.cwd || roots[0]?.path || "/Users/labulubius";

  function openSession(id: string) {
    setOpenTabs((prev) => (prev.includes(id) ? prev : [...prev, id]));
    setActiveTab(id);
  }

  function closeTab(id: string) {
    setOpenTabs((prev) => {
      const next = prev.filter((x) => x !== id);
      if (activeTab === id) setActiveTab(next[next.length - 1] || null);
      if (splitTab === id) setSplitTab(null);
      return next;
    });
  }

  function toggleSplit() {
    if (splitTab) {
      setSplitTab(null);
      return;
    }
    const candidate = openTabs.find((id) => id !== activeTab) || sessions.find((s) => s.id !== activeTab)?.id;
    if (candidate) {
      if (!openTabs.includes(candidate)) setOpenTabs((p) => [...p, candidate]);
      setSplitTab(candidate);
    }
  }

  async function onCreateSession(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const agentInfo = health?.agents.find((a) => a.id === newAgent);
      const { session } = await agentApiJson<{ session: SessionDetail }>("/api/agents/sessions", {
        method: "POST",
        body: JSON.stringify({
          agent: newAgent,
          cwd: newCwd || roots[0]?.path,
          title: newTitle.trim() || undefined,
          mode: agentInfo?.modes[0] || "default",
          effort: "medium",
        }),
      });
      setShowNewDialog(false);
      setNewTitle("");
      await refreshAll();
      openSession(session.id);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Failed to create session");
    } finally {
      setCreating(false);
    }
  }

  async function onDeleteSession(id: string) {
    try {
      await agentApiJson(`/api/agents/sessions/${encodeURIComponent(id)}`, { method: "DELETE" });
      closeTab(id);
      await refreshAll();
    } catch {
      // ignore
    }
  }

  function handleTakeover(session: SessionDetail) {
    let cmd = "";
    if (session.agent === "claude") {
      cmd = session.nativeSessionId ? `claude --resume ${session.nativeSessionId}` : "claude";
    } else if (session.agent === "agy") {
      cmd = session.nativeSessionId ? `agy --resume ${session.nativeSessionId}` : "agy";
    } else if (session.agent === "codex") {
      cmd = session.nativeSessionId ? `codex resume ${session.nativeSessionId}` : "codex";
    }
    setTerminalCmd(cmd);
    setShowTerminal(true);
  }

  const filteredSessions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.agent.toLowerCase().includes(q) ||
        s.cwd.toLowerCase().includes(q)
    );
  }, [sessions, search]);

  return (
    <div className={styles.workbench}>
      <div className={styles.mainRow}>
        {/* Left Session Explorer */}
        <aside id="page-sidebar" className={styles.sidebar} aria-label="Agent sessions">
          <div className={styles.sidebarHeader}>
            <button
              type="button"
              className={styles.newSessionBtn}
              onClick={() => setShowNewDialog(true)}
            >
              <Plus size={14} />
              <span>New Agent Session</span>
            </button>
            <input
              className={styles.searchInput}
              type="search"
              placeholder="Filter sessions..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className={styles.sessionList}>
            {bannerError && <div className={styles.errorBanner}>{bannerError}</div>}
            {(["claude", "agy", "codex"] as AgentId[]).map((agentKey) => {
              const list = filteredSessions.filter((s) => s.agent === agentKey);
              if (list.length === 0) return null;
              return (
                <div key={agentKey}>
                  <div className={styles.sessionGroupLabel}>
                    {agentKey === "claude" ? "Claude Code" : agentKey === "agy" ? "Antigravity" : "Codex"}
                  </div>
                  {list.map((s) => (
                    <div
                      key={s.id}
                      className={`${styles.sessionItem} ${activeTab === s.id ? styles.sessionItemActive : ""}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => openSession(s.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          openSession(s.id);
                        }
                      }}
                    >
                      <span
                        className={`${styles.statusDot} ${s.running ? styles.statusDotRunning : ""}`}
                      />
                      <span className={styles.sessionItemMeta}>
                        <span className={styles.sessionTitle}>{s.title}</span>
                        <span className={styles.sessionSub}>{s.cwd.replace("/Users/labulubius", "~")}</span>
                      </span>
                      <button
                        type="button"
                        className={styles.sessionDeleteBtn}
                        onClick={(e) => {
                          e.stopPropagation();
                          void onDeleteSession(s.id);
                        }}
                        title="Delete session"
                        aria-label={`Delete ${s.title}`}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              );
            })}
            {filteredSessions.length === 0 && !bannerError && (
              <p style={{ padding: 12, fontSize: 12, color: "var(--text-muted)" }}>
                No sessions yet. Click &ldquo;New Agent Session&rdquo; to start.
              </p>
            )}
          </div>

          <div className={styles.sidebarFooter}>
            <span className={styles.onlineBadge}>
              <span className={health?.ok ? styles.onlineDot : styles.offlineDot} />
              <span>{health?.ok ? health.host : "Gateway Offline"}</span>
            </span>
            <span>{health?.agents.filter((a) => a.available).length ?? 0} engines</span>
          </div>
        </aside>

        {/* Center Workbench + Bottom Terminal */}
        <div className={styles.centerCol}>
          <div className={styles.tabBar}>
            <div className={styles.tabsScroll} role="tablist">
              {openTabs.map((tabId) => {
                const s = sessions.find((x) => x.id === tabId);
                if (!s) return null;
                const isActive = activeTab === tabId || splitTab === tabId;
                return (
                  <button
                    key={tabId}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === tabId}
                    className={`${styles.tabBtn} ${isActive ? styles.tabBtnActive : ""}`}
                    onClick={() => setActiveTab(tabId)}
                  >
                    <span className={`${styles.statusDot} ${s.running ? styles.statusDotRunning : ""}`} />
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{s.title}</span>
                    <span
                      className={styles.tabClose}
                      role="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.stopPropagation();
                        closeTab(tabId);
                      }}
                    >
                      <X size={12} />
                    </span>
                  </button>
                );
              })}
            </div>

            <div className={styles.tabActions}>
              <button
                type="button"
                className={`${styles.iconActionBtn} ${splitTab ? styles.iconActionBtnActive : ""}`}
                onClick={toggleSplit}
                disabled={sessions.length < 2}
                title="Toggle split view (run two agents side-by-side)"
              >
                <Columns2 size={13} />
                <span>Split</span>
              </button>
              <button
                type="button"
                className={`${styles.iconActionBtn} ${desktopMode !== "off" ? styles.iconActionBtnActive : ""}`}
                onClick={() =>
                  setDesktopMode((m) =>
                    m === "off" ? (activeTab ? "split" : "full") : m === "split" ? "full" : "off"
                  )
                }
                title="Toggle Mac mini Desktop (noVNC: Off → Split → Full)"
              >
                <Monitor size={13} />
                <span>{desktopMode === "full" ? "Desktop (Full)" : desktopMode === "split" ? "Desktop (Split)" : "Desktop"}</span>
              </button>
              <button
                type="button"
                className={styles.iconActionBtn}
                onClick={() => setMcpAgent(activeSession?.agent || "claude")}
                title="Manage MCP servers"
              >
                <Plug size={13} />
                <span>MCP</span>
              </button>
              <button
                type="button"
                className={`${styles.iconActionBtn} ${showTerminal ? styles.iconActionBtnActive : ""}`}
                onClick={() => setShowTerminal((v) => !v)}
                title="Toggle Mac mini PTY terminal (Ctrl+`)"
              >
                <Terminal size={13} />
                <span>Terminal</span>
              </button>
              <button
                type="button"
                className={`${styles.iconActionBtn} ${showInspector ? styles.iconActionBtnActive : ""}`}
                onClick={() => setShowInspector((v) => !v)}
                title="Toggle workspace inspector"
              >
                <PanelRight size={13} />
              </button>
            </div>
          </div>

          <div className={styles.panesWrap}>
            {desktopMode === "full" ? (
              <DesktopPane
                vncAvailable={Boolean(health?.vncAvailable)}
                onRefreshHealth={() => void refreshAll()}
                onClose={() => setDesktopMode("off")}
              />
            ) : activeTab ? (
              <>
                <AgentPane
                  key={activeTab}
                  sessionId={activeTab}
                  catalog={health?.agents || []}
                  onSessionUpdated={() => void refreshAll()}
                  onOpenFile={(p) => {
                    setShowInspector(true);
                    setRequestedFile(p);
                  }}
                  onOpenMcp={(a) => setMcpAgent(a)}
                  onTakeoverTerminal={handleTakeover}
                />
                {desktopMode === "split" ? (
                  <DesktopPane
                    vncAvailable={Boolean(health?.vncAvailable)}
                    onRefreshHealth={() => void refreshAll()}
                    onClose={() => setDesktopMode("off")}
                  />
                ) : splitTab && splitTab !== activeTab ? (
                  <AgentPane
                    key={splitTab}
                    sessionId={splitTab}
                    catalog={health?.agents || []}
                    onSessionUpdated={() => void refreshAll()}
                    onOpenFile={(p) => {
                      setShowInspector(true);
                      setRequestedFile(p);
                    }}
                    onOpenMcp={(a) => setMcpAgent(a)}
                    onTakeoverTerminal={handleTakeover}
                  />
                ) : null}
              </>
            ) : (
              <div className={styles.emptyPane}>
                <Bot size={36} />
                <h2>Mac mini Agent Workbench</h2>
                <p>
                  Launch Claude Code, Antigravity (agy), or Codex sessions on your Mac mini,
                  inspect files &amp; Git diffs, manage MCP servers, or open an interactive
                  sudo-capable PTY terminal.
                </p>
                <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
                  <button
                    type="button"
                    className={styles.sendBtn}
                    onClick={() => setShowNewDialog(true)}
                  >
                    <Plus size={13} />
                    <span>New Session</span>
                  </button>
                  <button
                    type="button"
                    className={styles.iconActionBtn}
                    onClick={() => setShowTerminal(true)}
                  >
                    <Terminal size={13} />
                    <span>Open Mac mini Terminal</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {showTerminal && (
            <TerminalDrawer
              cwd={activeCwd}
              initialCommand={terminalCmd}
              onClearInitialCommand={() => setTerminalCmd(null)}
              onClose={() => setShowTerminal(false)}
            />
          )}
        </div>

        {/* Right Workspace Inspector */}
        {showInspector && (
          <InspectorPanel
            cwd={activeCwd}
            activeSession={activeSession}
            health={health}
            requestedFile={requestedFile}
            onClearRequestedFile={() => setRequestedFile(null)}
          />
        )}
      </div>

      {showNewDialog && (
        <AccessibleDialog
          labelledBy="new-session-title"
          onClose={() => setShowNewDialog(false)}
          busy={creating}
          style={{ width: "min(440px, 92vw)" }}
        >
          <h2 id="new-session-title" style={{ margin: "0 0 12px", fontSize: 16 }}>
            New Agent Session
          </h2>
          <form className={styles.dialogForm} onSubmit={onCreateSession}>
            <div className={styles.fieldRow}>
              <label htmlFor="ns-agent">Agent Engine</label>
              <select
                id="ns-agent"
                className={styles.fieldInput}
                value={newAgent}
                onChange={(e) => setNewAgent(e.target.value as AgentId)}
              >
                {(health?.agents || [
                  { id: "claude", label: "Claude Code", available: true },
                  { id: "agy", label: "Antigravity (agy)", available: true },
                  { id: "codex", label: "Codex", available: true },
                ]).map((a) => (
                  <option key={a.id} value={a.id} disabled={!a.available}>
                    {a.label} {a.available ? "" : "(unavailable)"}
                  </option>
                ))}
              </select>
            </div>
            <div className={styles.fieldRow}>
              <label htmlFor="ns-cwd">Working Directory (Mac mini)</label>
              <select
                id="ns-cwd"
                className={styles.fieldInput}
                value={newCwd}
                onChange={(e) => setNewCwd(e.target.value)}
              >
                {roots.map((r) => (
                  <option key={r.path} value={r.path}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
            <div className={styles.fieldRow}>
              <label htmlFor="ns-title">Session Title (optional)</label>
              <input
                id="ns-title"
                className={styles.fieldInput}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Auto-named from first prompt"
              />
            </div>
            <div className={styles.dialogActions}>
              <button
                type="button"
                className={styles.iconActionBtn}
                onClick={() => setShowNewDialog(false)}
                disabled={creating}
              >
                Cancel
              </button>
              <button type="submit" className={styles.sendBtn} disabled={creating}>
                {creating ? "Creating..." : "Create Session"}
              </button>
            </div>
          </form>
        </AccessibleDialog>
      )}

      {mcpAgent && <McpDialog initialAgent={mcpAgent} onClose={() => setMcpAgent(null)} />}
    </div>
  );
}
