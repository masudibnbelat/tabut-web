// ---------------------------------------------------------------------------
// Share sheet + Black Hole sheet (v1.0.1; real broadcast v1.4.38).
// The eye button on the phone home screen: 1-2 taps open Share, 3+ taps
// open Black Hole (HomeScreen.kt). The Share tab hosts the REAL
// screen broadcast (SharePanel + useShareHost): starting it creates
// the room, captures this screen and relays encrypted frames — the
// link it shows is live the moment it appears. (Before v1.4.38 this
// sheet only minted a room link with no broadcast behind it, so a
// phone joining sat on "Connecting" forever.) Black Hole lives only
// on the phone.
// ---------------------------------------------------------------------------
"use client";

import { useState } from "react";
import { ExternalLink, Eye, EyeOff, StickyNote } from "lucide-react";
import {
  API_URL,
  ApiError,
  joinShare,
  parseShareLink,
  shareViewerLink,
  type Session,
} from "@/lib/tabut";
import type { ShareStatus } from "@/lib/share";
import { SharePanel } from "@/components/SharePanel";
import { GhostButton, Modal, PrimaryButton, Spinner } from "@/components/ui";

export function ShareSheet({
  open,
  onClose,
  session,
  shareStatus,
  localStream,
  viewerFrame,
  onStartShare,
  onStopShare,
  onToggleMic,
  onToggleSpeaker,
}: {
  open: boolean;
  onClose: () => void;
  session: Session;
  shareStatus: ShareStatus;
  localStream: MediaStream | null;
  viewerFrame: string;
  onStartShare: () => void;
  onStopShare: () => void;
  onToggleMic: () => void;
  onToggleSpeaker: () => void;
}) {
  const [sheetTab, setSheetTab] = useState<"share" | "join">("share");

  const [joinLink, setJoinLink] = useState("");
  const [joinPassword, setJoinPassword] = useState("");
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinError, setJoinError] = useState("");
  const [joinHost, setJoinHost] = useState("");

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
        <SharePanel
          status={shareStatus}
          localStream={localStream}
          viewerFrame={viewerFrame}
          onStart={onStartShare}
          onStop={onStopShare}
          onToggleMic={onToggleMic}
          onToggleSpeaker={onToggleSpeaker}
          hideWatch
        />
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
              placeholder={`${API_URL}/share/…?p=…`}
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
