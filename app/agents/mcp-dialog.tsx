"use client";

import { Plus, RefreshCw, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AccessibleDialog } from "@/app/accessible-dialog";
import { agentApiJson } from "./api";
import styles from "./agents.module.css";
import type { AgentId, McpListResult } from "./types";

export function McpDialog({
  initialAgent,
  onClose,
}: {
  initialAgent: AgentId;
  onClose: () => void;
}) {
  const [agent, setAgent] = useState<AgentId>(initialAgent);
  const [result, setResult] = useState<McpListResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState("");
  const [transport, setTransport] = useState<"stdio" | "http">("stdio");
  const [command, setCommand] = useState("");
  const [argsText, setArgsText] = useState("");
  const [url, setUrl] = useState("");

  const load = useCallback(async (target: AgentId) => {
    setLoading(true);
    setError(null);
    try {
      const data = await agentApiJson<McpListResult>(`/api/agents/mcp?agent=${target}`);
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load MCP servers");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void load(agent), 0);
    return () => window.clearTimeout(t);
  }, [agent, load]);

  async function onAdd(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await agentApiJson("/api/agents/mcp", {
        method: "POST",
        body: JSON.stringify({
          agent,
          name: name.trim(),
          transport,
          command: transport === "stdio" ? command.trim() : undefined,
          args: transport === "stdio" ? argsText.trim().split(/\s+/).filter(Boolean) : undefined,
          url: transport === "http" ? url.trim() : undefined,
        }),
      });
      setName("");
      setCommand("");
      setArgsText("");
      setUrl("");
      setShowAdd(false);
      await load(agent);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add MCP server");
    } finally {
      setBusy(false);
    }
  }

  async function onRemove(serverName: string) {
    setBusy(true);
    setError(null);
    try {
      await agentApiJson(
        `/api/agents/mcp?agent=${agent}&name=${encodeURIComponent(serverName)}`,
        { method: "DELETE" }
      );
      await load(agent);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove MCP server");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AccessibleDialog labelledBy="mcp-dialog-title" onClose={onClose} busy={busy} style={{ width: "min(620px, 94vw)" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
        <h2 id="mcp-dialog-title" style={{ margin: 0, fontSize: 16 }}>
          MCP Server Manager (Mac mini)
        </h2>
        <button type="button" className={styles.iconActionBtn} onClick={onClose} disabled={busy}>
          <X size={14} />
        </button>
      </div>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 12 }}>
        <div style={{ display: "flex", gap: 6 }}>
          {(["claude", "agy", "codex"] as AgentId[]).map((a) => (
            <button
              key={a}
              type="button"
              className={`${styles.iconActionBtn} ${agent === a ? styles.iconActionBtnActive : ""}`}
              onClick={() => setAgent(a)}
            >
              {a === "claude" ? "Claude Code" : a === "agy" ? "Antigravity" : "Codex"}
            </button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          <button type="button" className={styles.iconActionBtn} onClick={() => setShowAdd((s) => !s)}>
            <Plus size={13} />
            <span>Add MCP</span>
          </button>
          <button type="button" className={styles.iconActionBtn} onClick={() => void load(agent)} disabled={loading}>
            <RefreshCw size={13} />
          </button>
        </div>
      </div>

      {error && <div className={styles.errorBanner} style={{ marginBottom: 10 }}>{error}</div>}

      {showAdd && (
        <form className={styles.dialogForm} onSubmit={onAdd} style={{ marginBottom: 14, padding: 10, border: "1px solid var(--separator)", borderRadius: 6 }}>
          <div className={styles.fieldRow}>
            <label htmlFor="mcp-name">Server Name</label>
            <input id="mcp-name" className={styles.fieldInput} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. context7" required />
          </div>
          <div className={styles.fieldRow}>
            <label htmlFor="mcp-transport">Transport</label>
            <select id="mcp-transport" className={styles.fieldInput} value={transport} onChange={(e) => setTransport(e.target.value as "stdio" | "http")}>
              <option value="stdio">stdio (Local Command)</option>
              <option value="http">HTTP / Remote URL</option>
            </select>
          </div>
          {transport === "stdio" ? (
            <>
              <div className={styles.fieldRow}>
                <label htmlFor="mcp-cmd">Command</label>
                <input id="mcp-cmd" className={styles.fieldInput} value={command} onChange={(e) => setCommand(e.target.value)} placeholder="npx" required />
              </div>
              <div className={styles.fieldRow}>
                <label htmlFor="mcp-args">Arguments (space separated)</label>
                <input id="mcp-args" className={styles.fieldInput} value={argsText} onChange={(e) => setArgsText(e.target.value)} placeholder="-y @upstash/context7-mcp" />
              </div>
            </>
          ) : (
            <div className={styles.fieldRow}>
              <label htmlFor="mcp-url">Server URL</label>
              <input id="mcp-url" className={styles.fieldInput} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." required />
            </div>
          )}
          <div className={styles.dialogActions}>
            <button type="button" className={styles.iconActionBtn} onClick={() => setShowAdd(false)}>Cancel</button>
            <button type="submit" className={styles.sendBtn} disabled={busy}>Save MCP</button>
          </div>
        </form>
      )}

      <div style={{ maxHeight: 320, overflowY: "auto", display: "flex", flexDirection: "column", gap: 6 }}>
        {loading && <p style={{ fontSize: 12.5, color: "var(--text-muted)" }}>Checking MCP servers on Mac mini...</p>}
        {!loading && result && result.servers.length > 0 && result.servers.map((srv) => (
          <div
            key={srv.name}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              padding: "8px 10px",
              border: "1px solid var(--separator)",
              borderRadius: 6,
              background: "var(--view-alt)",
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 13 }}>{srv.name}</div>
              <div style={{ fontSize: 11.5, color: "var(--text-muted)", fontFamily: "var(--font-mono), monospace", wordBreak: "break-all" }}>
                {srv.detail}
              </div>
            </div>
            <button
              type="button"
              className={styles.iconActionBtn}
              onClick={() => void onRemove(srv.name)}
              disabled={busy}
              title={`Remove ${srv.name}`}
            >
              <Trash2 size={13} />
            </button>
          </div>
        ))}
        {!loading && result && result.servers.length === 0 && (
          <pre className={styles.toolPre}>{result.raw || "No MCP servers configured."}</pre>
        )}
      </div>
    </AccessibleDialog>
  );
}
