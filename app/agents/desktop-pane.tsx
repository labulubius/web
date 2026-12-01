"use client";

import {
  Check,
  Clipboard,
  Copy,
  Maximize2,
  Monitor,
  Plug,
  RefreshCw,
  Scaling,
  Unplug,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { agentApiJson } from "./api";
import styles from "./agents.module.css";

type ConnState = "idle" | "connecting" | "connected" | "auth" | "error";

const ENABLE_VNC_CMD = `sudo /System/Library/CoreServices/RemoteManagement/ARDAgent.app/Contents/Resources/kickstart -activate -configure -access -on -clientopts -setvnclegacy -vnclegacy yes -clientopts -setvncpw -vncpw "YOUR_VNC_PASSWORD" -restart -agent -privs -all`;

export function DesktopPane({
  vncAvailable,
  onRefreshHealth,
  onClose,
}: {
  vncAvailable: boolean;
  onRefreshHealth: () => void;
  onClose: () => void;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const rfbRef = useRef<import("@novnc/novnc").default | null>(null);

  const [state, setState] = useState<ConnState>("idle");
  const [statusMsg, setStatusMsg] = useState("Ready to connect to Mac mini Screen Sharing");
  const [scaleFit, setScaleFit] = useState(true);
  const [username, setUsername] = useState("labulubius");
  const [password, setPassword] = useState("");
  const [credTypes, setCredTypes] = useState<string[]>(["username", "password"]);
  const [showClipboard, setShowClipboard] = useState(false);
  const [clipboardText, setClipboardText] = useState("");
  const [copiedCmd, setCopiedCmd] = useState(false);

  const disconnect = useCallback(() => {
    if (rfbRef.current) {
      try {
        rfbRef.current.disconnect();
      } catch {
        // ignore
      }
      rfbRef.current = null;
    }
    setState("idle");
    setStatusMsg("Disconnected");
  }, []);

  const connect = useCallback(async () => {
    if (!canvasRef.current) return;
    disconnect();
    setState("connecting");
    setStatusMsg("Requesting one-time VNC ticket...");

    try {
      const { ticket } = await agentApiJson<{ ticket: string }>("/api/agents/ws-ticket", {
        method: "POST",
        body: JSON.stringify({ purpose: "vnc" }),
      });

      const baseWs = (
        process.env.NEXT_PUBLIC_AGENTS_WS_URL || "wss://agents-ws.labulubius.com/ws/terminal"
      ).replace(/\/ws\/terminal\/?$/, "");
      const vncUrl = `${baseWs}/ws/vnc?ticket=${encodeURIComponent(ticket)}`;

      const { default: RFB } = await import("@novnc/novnc");
      if (!canvasRef.current) return;
      canvasRef.current.innerHTML = "";

      const rfb = new RFB(canvasRef.current, vncUrl);
      rfb.scaleViewport = scaleFit;
      rfb.resizeSession = false;
      rfb.focusOnClick = true;
      rfbRef.current = rfb;

      rfb.addEventListener("connect", () => {
        setState("connected");
        setStatusMsg("Connected to Mac mini Desktop");
      });

      rfb.addEventListener("disconnect", (ev) => {
        rfbRef.current = null;
        const clean = Boolean(ev.detail?.clean);
        setState(clean ? "idle" : "error");
        setStatusMsg(clean ? "Disconnected" : "Connection closed (check VNC status or password)");
      });

      rfb.addEventListener("credentialsrequired", (ev) => {
        const types = Array.isArray(ev.detail?.types)
          ? (ev.detail.types as string[])
          : ["password"];
        setCredTypes(types);
        setState("auth");
        setStatusMsg(
          types.includes("username")
            ? "Sign in with Mac mini macOS account (Apple ARD)"
            : "Enter Mac mini VNC password"
        );
      });

      rfb.addEventListener("securityfailure", (ev) => {
        const reason = ev.detail?.reason ? String(ev.detail.reason) : "Authentication failed";
        setState("error");
        setStatusMsg(reason);
      });

      rfb.addEventListener("clipboard", (ev) => {
        const text = ev.detail?.text;
        if (typeof text === "string") {
          setClipboardText(text);
        }
      });
    } catch (err) {
      setState("error");
      setStatusMsg(err instanceof Error ? err.message : "Failed to connect to VNC");
    }
  }, [disconnect, scaleFit]);

  useEffect(() => {
    if (rfbRef.current) {
      rfbRef.current.scaleViewport = scaleFit;
    }
  }, [scaleFit]);

  useEffect(() => {
    return () => {
      if (rfbRef.current) {
        try {
          rfbRef.current.disconnect();
        } catch {
          // ignore
        }
        rfbRef.current = null;
      }
    };
  }, []);

  function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!rfbRef.current || !password) return;
    if (credTypes.includes("username")) {
      rfbRef.current.sendCredentials({ username: username.trim() || "labulubius", password });
    } else {
      rfbRef.current.sendCredentials({ password });
    }
    setPassword("");
    setState("connecting");
    setStatusMsg("Authenticating...");
  }

  function sendClipboard() {
    if (!rfbRef.current || !clipboardText) return;
    rfbRef.current.clipboardPasteFrom(clipboardText);
    setShowClipboard(false);
  }

  async function toggleFullscreen() {
    if (!wrapRef.current) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await wrapRef.current.requestFullscreen();
      }
    } catch {
      // ignore
    }
  }

  async function copyEnableCmd() {
    try {
      await navigator.clipboard.writeText(ENABLE_VNC_CMD);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // ignore
    }
  }

  return (
    <div ref={wrapRef} className={styles.desktopPane}>
      <div className={styles.paneHeader}>
        <div className={styles.paneHeaderLeft}>
          <span className={styles.agentPill}>
            <Monitor size={12} />
            Mac mini Desktop (noVNC)
          </span>
          <span
            style={{
              fontSize: 12,
              color:
                state === "connected"
                  ? "var(--positive)"
                  : state === "error"
                    ? "var(--negative)"
                    : "var(--text-muted)",
            }}
          >
            {statusMsg}
          </span>
        </div>

        <div className={styles.tabActions}>
          {state === "connected" || state === "connecting" || state === "auth" ? (
            <button type="button" className={styles.iconActionBtn} onClick={disconnect}>
              <Unplug size={12} />
              <span>Disconnect</span>
            </button>
          ) : (
            <button
              type="button"
              className={styles.sendBtn}
              onClick={() => void connect()}
              disabled={!vncAvailable}
            >
              <Plug size={12} />
              <span>Connect</span>
            </button>
          )}
          <button
            type="button"
            className={`${styles.iconActionBtn} ${scaleFit ? styles.iconActionBtnActive : ""}`}
            onClick={() => setScaleFit((v) => !v)}
            title="Toggle Fit to Pane vs 1:1 Native"
          >
            <Scaling size={12} />
            <span>{scaleFit ? "Fit" : "1:1"}</span>
          </button>
          <button
            type="button"
            className={`${styles.iconActionBtn} ${showClipboard ? styles.iconActionBtnActive : ""}`}
            onClick={() => setShowClipboard((v) => !v)}
            disabled={state !== "connected"}
            title="Sync clipboard text with Mac mini"
          >
            <Clipboard size={12} />
          </button>
          <button
            type="button"
            className={styles.iconActionBtn}
            onClick={() => void toggleFullscreen()}
            title="Fullscreen desktop"
          >
            <Maximize2 size={12} />
          </button>
          <button
            type="button"
            className={styles.iconActionBtn}
            onClick={onClose}
            title="Close desktop view"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {showClipboard && (
        <div className={styles.desktopClipboardBar}>
          <input
            className={styles.fieldInput}
            style={{ flex: 1 }}
            value={clipboardText}
            onChange={(e) => setClipboardText(e.target.value)}
            placeholder="Paste text to send to Mac mini clipboard..."
          />
          <button type="button" className={styles.sendBtn} onClick={sendClipboard}>
            Send to Mac
          </button>
        </div>
      )}

      <div className={styles.desktopStage}>
        <div ref={canvasRef} className={styles.desktopCanvas} />

        {!vncAvailable && state === "idle" && (
          <div className={styles.desktopOverlay}>
            <div className={styles.desktopCard}>
              <Monitor size={28} />
              <h3>Mac mini Screen Sharing (VNC :5900) is not active</h3>
              <p>
                Enable Screen Sharing with a VNC password on your Mac mini (System Settings →
                General → Sharing → Screen Sharing → enable &ldquo;VNC viewers may control screen
                with password&rdquo;), or run the command below in the bottom Terminal drawer:
              </p>
              <div className={styles.codeBlock} style={{ width: "100%", textAlign: "left" }}>
                <div className={styles.codeHeader}>
                  <span>macOS Terminal (replace YOUR_VNC_PASSWORD)</span>
                  <button type="button" className={styles.copyBtn} onClick={copyEnableCmd}>
                    {copiedCmd ? <Check size={12} /> : <Copy size={12} />}
                    <span>{copiedCmd ? "Copied" : "Copy"}</span>
                  </button>
                </div>
                <pre className={styles.codePre}>
                  <code>{ENABLE_VNC_CMD}</code>
                </pre>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className={styles.sendBtn} onClick={onRefreshHealth}>
                  <RefreshCw size={12} />
                  <span>Re-check VNC Status</span>
                </button>
                <button type="button" className={styles.iconActionBtn} onClick={() => void connect()}>
                  <span>Try Connect Anyway</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {vncAvailable && state === "idle" && (
          <div className={styles.desktopOverlay}>
            <div className={styles.desktopCard}>
              <Monitor size={28} />
              <h3>Mac mini Desktop Ready</h3>
              <p>
                Screen Sharing (:5900) is listening on Mac mini. Click Connect to open an
                authenticated noVNC session over your encrypted tunnel.
              </p>
              <button type="button" className={styles.sendBtn} onClick={() => void connect()}>
                <Plug size={13} />
                <span>Connect to Mac mini Desktop</span>
              </button>
            </div>
          </div>
        )}

        {state === "auth" && (
          <div className={styles.desktopOverlay}>
            <form className={styles.desktopCard} onSubmit={submitPassword}>
              <Monitor size={24} />
              <h3>{credTypes.includes("username") ? "Sign in to Mac mini" : "Enter VNC Password"}</h3>
              <p>
                {credTypes.includes("username")
                  ? "Use your Mac mini macOS account username and login password (encrypted, never stored)."
                  : "Your password is sent directly to macOS VNC and never stored."}
              </p>
              {credTypes.includes("username") && (
                <input
                  type="text"
                  className={styles.fieldInput}
                  style={{ width: "100%" }}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="macOS username (e.g. labulubius)"
                  required
                />
              )}
              <input
                type="password"
                className={styles.fieldInput}
                style={{ width: "100%" }}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={credTypes.includes("username") ? "Mac mini login password" : "Mac mini VNC password"}
                autoFocus
                required
              />
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className={styles.iconActionBtn} onClick={disconnect}>
                  Cancel
                </button>
                <button type="submit" className={styles.sendBtn}>
                  Unlock Desktop
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
