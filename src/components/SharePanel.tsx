"use client";

// Screen share tab (v1.4.0): host a screen share from the web and
// hand out the link. Screen only — no camera share on web, by
// design. Viewers watch in the phone app or any browser.

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Eye, Mic, MicOff, MonitorUp, Square, Volume2, VolumeX } from "lucide-react";
import { GhostButton, PrimaryButton, Spinner } from "@/components/ui";
import type { ShareStatus } from "@/lib/share";

export function SharePanel({
  status,
  localStream,
  viewerFrame,
  onStart,
  onStop,
  onToggleMic,
  onToggleSpeaker,
  hideWatch = false,
}: {
  status: ShareStatus;
  localStream: MediaStream | null;
  viewerFrame: string;
  onStart: () => void;
  onStop: () => void;
  onToggleMic: () => void;
  onToggleSpeaker: () => void;
  /** Inside the share sheet the Join tab already covers watching. */
  hideWatch?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [watchLink, setWatchLink] = useState("");
  const previewRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (previewRef.current && localStream) {
      previewRef.current.srcObject = localStream;
      void previewRef.current.play().catch(() => undefined);
    }
  }, [localStream]);

  const live = status.phase === "live";
  const starting = status.phase === "starting";
  // Viewer camera on: the viewer is the main picture, big.
  // No self preview while they are on — the host screen
  // preview returns when their camera goes off.
  const showViewer = live && viewerFrame !== "";

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(status.link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked — the link stays selectable below.
    }
  }

  function watch() {
    const link = watchLink.trim();
    if (!link) return;
    window.open(link, "_blank", "noopener");
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-[5%] pt-4 pb-8">
      <div className="rounded-[20px] bg-card p-4">
        <div className="flex items-center gap-2.5">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-brandcontainer text-brandsoft">
            <MonitorUp size={22} />
          </span>
          <div>
            <p className="text-row font-bold">Screen share</p>
            <p className="text-micro text-faint">End-to-end encrypted · works until you stop it</p>
          </div>
          {live && (
            <span className="ml-auto flex items-center gap-1.5 rounded-full bg-danger/10 px-2.5 py-1 text-micro font-bold text-danger">
              <span className="h-2 w-2 animate-pulse rounded-full bg-danger" /> LIVE
            </span>
          )}
        </div>

        {!live && !starting && (
          <>
            <p className="mt-3 text-caption leading-relaxed text-muted">
              Share your screen with a link. Anyone with the link can watch in the Tabut app or a
              browser — the video is encrypted in this tab, the server never sees it.
            </p>
            <PrimaryButton onClick={onStart} className="mt-3 h-11 w-full text-caption">
              <MonitorUp size={17} /> Share my screen
            </PrimaryButton>
          </>
        )}

        {starting && <Spinner label="Starting share…" />}

        {live && (
          <>
            {showViewer ? (
              <div className="relative mt-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={viewerFrame}
                  alt="Viewer"
                  className="aspect-video w-full rounded-[14px] bg-black object-contain"
                />
                <span className="absolute bottom-2 left-2 rounded-full bg-black/60 px-2.5 py-1 text-micro font-bold text-white">
                  {status.viewerName ? `@${status.viewerName}` : "Viewer"}
                </span>
              </div>
            ) : null}
            {/* Kept mounted (hidden) while the viewer is big so
                the stream survives the swap back. */}
            <video
              ref={previewRef}
              muted
              playsInline
              className={`${showViewer ? "hidden" : "mt-3"} aspect-video w-full rounded-[14px] bg-black object-contain`}
            />
            <div className="mt-3 flex items-center gap-2">
              <input
                readOnly
                value={status.link}
                onFocus={(e) => e.target.select()}
                className="min-w-0 flex-1 rounded-[10px] border border-line bg-surface px-3 py-2 text-micro text-muted outline-none"
              />
              <GhostButton onClick={() => void copyLink()} className="h-9 shrink-0 px-3 text-caption">
                {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "Copied" : "Copy"}
              </GhostButton>
            </div>
            <p className="mt-2 flex items-center gap-1.5 text-caption text-muted">
              <Eye size={15} />
              {status.viewers === 0
                ? "Waiting for a viewer…"
                : `${status.viewers} watching${status.appViewers ? ` · ${status.appViewers} in app` : ""}${status.webViewers ? ` · ${status.webViewers} in browser` : ""}`}
            </p>
            <div className="mt-3 flex gap-2">
              <GhostButton onClick={onToggleMic} className="h-11 flex-1 text-caption">
                {status.micOn ? <Mic size={17} /> : <MicOff size={17} />}
                {status.micOn ? "Mic on" : "Mic off"}
              </GhostButton>
              <GhostButton onClick={onToggleSpeaker} className="h-11 flex-1 text-caption">
                {status.speakerOn ? <Volume2 size={17} /> : <VolumeX size={17} />}
                {status.speakerOn ? "Speaker on" : "Speaker off"}
              </GhostButton>
              <button
                type="button"
                onClick={onStop}
                className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-danger text-caption font-semibold text-white"
              >
                <Square size={16} /> Stop sharing
              </button>
            </div>
          </>
        )}

        {status.error && <p className="mt-2 text-caption text-danger">{status.error}</p>}
      </div>

      {!hideWatch && (
      <div className="mt-4 rounded-[20px] bg-card p-4">
        <p className="text-row font-bold">Watch a share</p>
        <p className="mt-1 text-caption leading-relaxed text-muted">
          Paste a Tabut share link to watch it in a new tab.
        </p>
        <div className="mt-3 flex gap-2">
          <input
            value={watchLink}
            onChange={(e) => setWatchLink(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") watch();
            }}
            placeholder="https://…/share/…"
            className="min-w-0 flex-1 rounded-[10px] border border-line bg-surface px-3 py-2 text-caption outline-none focus:border-brand"
          />
          <PrimaryButton onClick={watch} disabled={!watchLink.trim()} className="h-10 shrink-0 px-4 text-caption">
            Watch
          </PrimaryButton>
        </div>
      </div>
      )}
    </div>
  );
}
