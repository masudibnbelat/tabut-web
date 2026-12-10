// ---------------------------------------------------------------------------
// Share sheet + Black Hole sheet (v1.0.1).
// The eye button on the phone home screen: 1-2 taps open Share, 3+ taps
// open Black Hole (HomeScreen.kt). The web mirrors the gesture and the
// screens — with the web's honest limits: the browser cannot broadcast
// its own screen in v1.0.1 (it can create a real share room and
// hand out the link), and Black Hole lives only on the phone.
// ---------------------------------------------------------------------------
"use client";

import { useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Monitor,
  Share2,
  StickyNote,
  X,
} from "lucide-react";
import {
  ApiError,
  createShare,
  joinShare,
  parseShareLink,
  revokeShare,
  shareViewerLink,
  type Session,
  type ShareSession,
} from "@/lib/tabut";
import { GhostButton, Modal, PrimaryButton, Spinner } from "@/components/ui";

export interface LiveShare {
  roomId: string;
  kind: string;
  link: string;
}

export function ShareSheet({
  open,
  onClose,
  session,
  liveShare,
  onLiveChange,
}: {
  open: boolean;
  onClose: () => void;
  session: Session;
  liveShare: LiveShare | null;
  onLiveChange: (s: LiveShare | null) => void;
}) {
  const [sheetTab, setSheetTab] = useState<"share" | "join">("share");
  // Web shares screen only — no camera share (user, 2026-12-10).
  const kind = "screen" as const;
  const [viewer, setViewer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<ShareSession | null>(null);
  const [copied, setCopied] = useState(false);

  const [joinLink, setJoinLink] = useState("");
  const [joinPassword, setJoinPassword] = useState("");
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinError, setJoinError] = useState("");
  const [joinHost, setJoinHost] = useState("");

  function resetShareState() {
    setBusy(false);
    setError("");
    setCreated(null);
    setCopied(false);
  }

  async function onCreate() {
    setBusy(true);
    setError("");
    try {
      const viewerName = viewer.trim() === "" ? "*" : viewer.trim().toLowerCase();
      const s = await createShare(session.token, kind, viewerName);
      setCreated(s);
      onLiveChange({
        roomId: s.room_id,
        kind: s.kind,
        link: shareViewerLink(s.room_id, s.password),
      });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not create the share link.");
    } finally {
      setBusy(false);
    }
  }

  async function onEndShare() {
    const roomId = created?.room_id ?? liveShare?.roomId;
    if (!roomId) return;
    setBusy(true);
    try {
      await revokeShare(session.token, roomId);
    } catch {
      // Revoke is best-effort: the room is dead to us either way.
    } finally {
      onLiveChange(null);
      setCreated(null);
      setBusy(false);
    }
  }

  async function onJoin() {
    const parsed = parseShareLink(joinLink);
    const roomId = parsed?.roomId ?? "";
    const password = parsed?.password || joinPassword.trim();
    if (!roomId || !password) {
      setJoinError("Paste a full share link, or a room id and its password.");
      return;
    }
    setJoinBusy(true);
    setJoinError("");
    setJoinHost("");
    try {
      const res = await joinShare(session.token, roomId, password);
      setJoinHost(res.host_username);
      window.open(shareViewerLink(roomId, password), "_blank", "noopener");
    } catch (e) {
      setJoinError(
        e instanceof ApiError
          ? `${e.message} — you can still try opening the link directly.`
          : "Could not join the share.",
      );
    } finally {
      setJoinBusy(false);
    }
  }

  const viewerLink = created ? shareViewerLink(created.room_id, created.password) : "";

  return (
    <Modal
      open={open}
      onClose={() => {
        onClose();
      }}
      title="Screen Share"
      wide
    >
      <div className="mb-4 flex rounded-full bg-surface p-1">
        {(
          [
            ["share", "Share"],
            ["join", "Join"],
          ] as const
        ).map(([t, label]) => (
          <button
            key={t}
            type="button"
            onClick={() => {
              setSheetTab(t);
              setError("");
              setJoinError("");
            }}
            className={`flex-1 rounded-full py-2.5 text-body font-bold ${
              sheetTab === t ? "bg-brand text-white" : "text-muted"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {sheetTab === "share" && (
        <>
          {!created ? (
            <>
              <div className="flex flex-col items-center gap-2 rounded-[20px] border border-brand bg-brandcontainer p-5">
                <span className="flex h-14 w-14 items-center justify-center rounded-full bg-brand text-white">
                  <Monitor size={26} />
                </span>
                <span className="text-row font-bold">Screen</span>
                <Check size={18} className="text-brandsoft" />
              </div>

              <label className="mt-4 block text-caption font-semibold text-muted">
                Share with (optional — leave empty for an open link)
                <input
                  value={viewer}
                  onChange={(e) => setViewer(e.target.value)}
                  placeholder="username, or empty for anyone with the link"
                  className="mt-1.5 h-[52px] w-full rounded-[16px] border border-line bg-card px-4 text-body outline-none"
                />
              </label>

              {error && <p className="mt-3 text-body text-danger">{error}</p>}
              <PrimaryButton onClick={onCreate} disabled={busy} className="mt-5 w-full">
                {busy ? <Spinner label="Creating…" /> : <Share2 size={20} />}
                {!busy && "Create share link"}
              </PrimaryButton>
              <p className="mt-3 text-caption leading-relaxed text-muted">
                The link is real — anyone with it can watch once a broadcast starts. Starting
                the live screen broadcast from this browser is not in v1.0.1: open the
                link in the Tabut phone app to broadcast into this room. The link works until
                you end the share.
              </p>
            </>
          ) : (
            <>
              <p className="text-body leading-relaxed">
                Your {created.kind} share room is ready. Share this link:
              </p>
              <p className="mt-3 rounded-[12px] bg-card p-3 text-body break-all text-brandsoft">
                {viewerLink}
              </p>
              <div className="mt-4 flex gap-2.5">
                <PrimaryButton
                  className="flex-1"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(viewerLink);
                      setCopied(true);
                    } catch {
                      setCopied(false);
                    }
                  }}
                >
                  <Copy size={18} /> {copied ? "Copied" : "Copy link"}
                </PrimaryButton>
                <GhostButton
                  className="flex-1"
                  onClick={() => window.open(viewerLink, "_blank", "noopener")}
                >
                  <ExternalLink size={18} /> Open viewer
                </GhostButton>
              </div>
              <GhostButton
                className="mt-2.5 w-full text-danger!"
                onClick={onEndShare}
                disabled={busy}
              >
                <X size={18} /> End share
              </GhostButton>
              <button
                type="button"
                className="mt-3 w-full text-center text-caption text-muted underline"
                onClick={resetShareState}
              >
                Create another share link
              </button>
            </>
          )}
        </>
      )}

      {sheetTab === "join" && (
        <>
          <label className="block text-caption font-semibold text-muted">
            Share link
            <textarea
              value={joinLink}
              onChange={(e) => {
                setJoinLink(e.target.value);
                const p = parseShareLink(e.target.value);
                if (p?.password) setJoinPassword(p.password);
              }}
              rows={3}
              placeholder="https://tabut.onrender.com/share/…?p=…"
              className="mt-1.5 w-full resize-none rounded-[16px] border border-line bg-card p-4 text-body outline-none"
            />
          </label>
          <label className="mt-3 block text-caption font-semibold text-muted">
            Password (filled in from the link when present)
            <input
              value={joinPassword}
              onChange={(e) => setJoinPassword(e.target.value)}
              placeholder="Share password"
              className="mt-1.5 h-[52px] w-full rounded-[16px] border border-line bg-card px-4 text-body outline-none"
            />
          </label>
          {joinHost && (
            <p className="mt-3 text-body text-success">
              Host: @{joinHost} — the viewer opened in a new tab.
            </p>
          )}
          {joinError && <p className="mt-3 text-body text-danger">{joinError}</p>}
          <PrimaryButton onClick={onJoin} disabled={joinBusy} className="mt-5 w-full">
            {joinBusy ? <Spinner label="Joining…" /> : "Join share"}
          </PrimaryButton>
          {joinError && (
            <GhostButton
              className="mt-2.5 w-full"
              onClick={() => {
                const p = parseShareLink(joinLink);
                if (p) window.open(shareViewerLink(p.roomId, joinPassword.trim()), "_blank", "noopener");
              }}
            >
              <ExternalLink size={18} /> Open link anyway
            </GhostButton>
          )}
          <p className="mt-3 text-caption leading-relaxed text-muted">
            Joining opens the server&apos;s viewer page, where the host&apos;s screen or
            camera appears once they are broadcasting.
          </p>
        </>
      )}
    </Modal>
  );
}

export function BlackHoleSheet({
  open,
  onClose,
  onOpenNote,
}: {
  open: boolean;
  onClose: () => void;
  onOpenNote: () => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title="Black Hole">
      <div className="flex flex-col items-center px-[4%] py-2 text-center">
        <span className="mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-card text-muted">
          <EyeOff size={28} />
        </span>
        <p className="text-body leading-relaxed text-muted">
          Black Hole — your hidden vault — lives only in the Tabut phone app. The web has no
          access to it, and nothing here can open it.
        </p>
        <p className="mt-2 text-body leading-relaxed text-muted">
          The closest thing on the web is Note to self: private notes saved in this browser
          only.
        </p>
      </div>
      <PrimaryButton
        className="mt-5 w-full"
        onClick={() => {
          onClose();
          onOpenNote();
        }}
      >
        <StickyNote size={18} /> Open Note to self
      </PrimaryButton>
      <GhostButton className="mt-2.5 w-full" onClick={onClose}>
        <Eye size={18} /> Close
      </GhostButton>
    </Modal>
  );
}
