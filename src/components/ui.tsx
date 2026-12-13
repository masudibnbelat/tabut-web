// ---------------------------------------------------------------------------
// Tabut Web — shared components. Built ONCE, used everywhere.
// No page duplicates modal/card/row markup: every sheet, card and list row
// in the app is one of these. All colours come from the Tailwind theme
// (which points at the CSS variables in globals.css) — no hex here.
// Icons: lucide-react only. Motion: 150–250ms, subtle, reduced-motion aware
// via <MotionConfig reducedMotion="user"> in the root layout.
// Sizing: % / flex wherever possible; fixed px only for avatars, icons,
// 1px borders and max-width caps.
// ---------------------------------------------------------------------------
"use client";

import { AnimatePresence, motion } from "motion/react";
import { Archive, Ban, Check, Clock, Code, Copy, Download, ExternalLink, Eye, File, FileSpreadsheet, FileText, Film, Forward, Image as ImageIcon, Loader2, Lock, MonitorUp, Music, Pause, Play, Presentation, RotateCcw, Search, Smartphone, Trash2, User, X } from "lucide-react";
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import {
  downloadMedia,
  getAvatarState,
  mediaLabel,
  mediaMime,
  parseContactCard,
  resolveAvatar,
  stickerAsset,
  type AvatarState,
  type ChatMessage,
  type MsgStatus,
} from "@/lib/tabut";
import { decryptMediaBytes, parseMediaMaterial } from "@/lib/e2ee";

// ---------------------------------------------------------------- Modal ---
export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
  dismissible = true,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  wide?: boolean;
  /** False for mandatory steps (recovery words, v1.4.47):
   *  no close button, backdrop tap and Escape do nothing. */
  dismissible?: boolean;
}) {
  useEffect(() => {
    if (!open || !dismissible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, dismissible]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
        >
          <button
            aria-label="Close"
            onClick={dismissible ? onClose : undefined}
            className="absolute inset-0 bg-black/55"
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            className={`relative max-h-[88vh] w-full overflow-y-auto rounded-t-[28px] bg-panel p-[5%] shadow-2xl sm:rounded-[28px] ${
              wide ? "sm:max-w-[560px]" : "sm:max-w-[440px]"
            }`}
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 40 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
          >
            <div className="mb-3 flex items-start justify-between gap-3">
              {title ? <h3 className="text-headline font-bold">{title}</h3> : <span />}
              {dismissible && (
                <IconButton label="Close" onClick={onClose}>
                  <X size={22} />
                </IconButton>
              )}
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ------------------------------------------------------------------ Card ---
export function Card({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={`rounded-[20px] bg-card ${className}`}>{children}</div>;
}

// ---------------------------------------------------------------- Avatar ---
function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.[0] ?? "?";
  const second = parts.length > 1 ? parts[1][0] ?? "" : "";
  return (first + second).toUpperCase();
}

/**
 * Avatar (v1.0.1) — fetches the bytes first and only renders an <img>
 * when the server really served an image. Encrypted photos (.tpe,
 * application/octet-stream) can only be decrypted on the phone, so they
 * show initials + a lock badge; missing photos show initials. A `src`
 * override (group photos) keeps the old direct-<img> behaviour.
 */
export function Avatar({
  username,
  displayName,
  size = 64,
  src,
  online = null,
}: {
  username: string;
  displayName?: string | null;
  size?: number;
  src?: string;
  /** Presence dot (v1.4.39): true = active now (green, gentle
   * pulse), false = away (grey), null = not a person / unknown. */
  online?: boolean | null;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const [resolved, setResolved] = useState<AvatarState | undefined>(() =>
    src ? undefined : getAvatarState(username),
  );
  const label = displayName ?? username;

  useEffect(() => {
    if (src) return;
    let alive = true;
    resolveAvatar(username).then((s) => {
      if (alive) setResolved(s);
    });
    return () => {
      alive = false;
    };
  }, [username, src]);

  const lockSize = Math.max(14, Math.round(size * 0.3));
  const body =
    src || resolved?.status === "image" ? (
      <img
        src={src ?? (resolved as { status: "image"; url: string }).url}
        alt={label}
        onError={() => setImgFailed(true)}
        loading="lazy"
        className="block h-full w-full object-cover"
      />
    ) : (
      initials(label)
    );

  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center overflow-visible rounded-full bg-surface font-semibold text-muted select-none"
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full">
        {!imgFailed ? body : initials(label)}
      </span>
      {online !== null && (
        <span
          className={`absolute -right-0.5 -bottom-0.5 rounded-full border-2 border-panel ${
            online ? "animate-pulse bg-online" : "bg-faint"
          }`}
          style={{
            width: Math.max(12, Math.round(size * 0.26)),
            height: Math.max(12, Math.round(size * 0.26)),
          }}
          title={online ? "Active now" : "Away"}
          aria-label={online ? "Active now" : "Away"}
        />
      )}
      {!src && resolved?.status === "encrypted" && !imgFailed && (
        <span
          className={`absolute -bottom-0.5 flex items-center justify-center rounded-full bg-brand text-white shadow ${
            online !== null ? "-left-0.5" : "-right-0.5"
          }`}
          style={{ width: lockSize, height: lockSize }}
          title="Encrypted photo — only the phone app can show it"
          aria-label="Encrypted photo — only the phone app can show it"
        >
          <Lock size={Math.max(9, Math.round(lockSize * 0.55))} />
        </span>
      )}
    </span>
  );
}

// ----------------------------------------------------------------- Ticks ---
/** Tabut ticks — same rule as the phone app: 1 = sent, 2 = delivered, 2 blue = read. */
/** One circled tick, the phone's delivery mark (v1.4.37):
 *  outline = sent/received, filled disc = seen. */
function CircledTick({ filled = false, className = "" }: { filled?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width="13" height="13" className={className} aria-hidden="true">
      <circle
        cx="12"
        cy="12"
        r="9.5"
        fill={filled ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="2"
      />
      <path
        d="M8 12.6l2.6 2.6L16.2 9.4"
        fill="none"
        stroke={filled ? "var(--bubble-mine)" : "currentColor"}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Delivery ticks exactly as the phone draws them: clock =
 *  sending, one circled tick = sent, two overlapping outline
 *  circles = received, two filled discs = seen. */
export function Ticks({ status }: { status?: MsgStatus }) {
  if (!status) return null;
  if (status === "pending")
    return <Clock size={13} className="opacity-85" aria-label="Sending" />;
  if (status === "sent") return <CircledTick className="shrink-0" />;
  const filled = status === "read";
  return (
    <span className="relative inline-block h-[13px] w-[20px] shrink-0" aria-label={filled ? "Seen" : "Received"}>
      <CircledTick filled={filled} className={`absolute left-0 top-0 ${filled ? "opacity-55" : ""}`} />
      <span className="absolute right-0 top-0 rounded-full bg-bubblemine">
        <CircledTick filled={filled} className="block" />
      </span>
    </span>
  );
}

// -------------------------------------------------------------- ChatRow ---
export function ChatRow({
  title,
  preview,
  time,
  username,
  displayName,
  avatarSrc,
  unread = 0,
  active = false,
  online = null,
  onClick,
}: {
  title: string;
  preview?: string;
  time?: string;
  username: string;
  displayName?: string | null;
  avatarSrc?: string;
  unread?: number;
  active?: boolean;
  online?: boolean | null;
  onClick: () => void;
}) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      whileTap={{ scale: 0.98 }}
      transition={{ duration: 0.15 }}
      className={`flex w-full items-center gap-3 px-[5%] py-3 text-left ${
        active ? "bg-card" : "hover:bg-hover"
      }`}
    >
      <Avatar username={username} displayName={displayName} src={avatarSrc} size={64} online={online} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="truncate text-row font-semibold">{title}</span>
          {time && <span className="shrink-0 text-micro text-faint">{time}</span>}
        </span>
        <span className="mt-0.5 flex items-center justify-between gap-2">
          <span className="truncate text-caption text-muted">{preview ?? ""}</span>
          {unread > 0 && (
            <span className="flex h-[22px] min-w-[22px] shrink-0 items-center justify-center rounded-full bg-brand px-1.5 text-xs font-bold text-white">
              {unread}
            </span>
          )}
        </span>
      </span>
    </motion.button>
  );
}

// ------------------------------------------------------------- MediaView ---
// Decrypted media for one message. Bytes come from the media relay
// (ciphertext) and are decrypted here with the message's material;
// the blob URL is cached for the session so scrolling never
// re-downloads. Documents load on demand; photo/video/voice load
// as soon as they render, like the phone's auto-download.

const mediaUrlCache = new Map<string, string>();
const mediaLoads = new Map<string, Promise<string>>();

function loadMediaUrl(token: string, msg: ChatMessage): Promise<string> {
  const media = msg.media!;
  return loadDecryptedMediaUrl(token, media.mediaId, media.material!, media.mediaKind, media.fileName);
}

/** Download + decrypt one media blob into an object URL (cached).
 * Shared by chat media and story media. */
export function loadDecryptedMediaUrl(
  token: string,
  mediaId: string,
  material: string,
  mediaKind: string,
  fileName?: string,
): Promise<string> {
  const cached = mediaUrlCache.get(mediaId);
  if (cached) return Promise.resolve(cached);
  const inflight = mediaLoads.get(mediaId);
  if (inflight) return inflight;
  const load = (async () => {
    const cipher = await downloadMedia(token, mediaId);
    const plain = await decryptMediaBytes(cipher, material);
    const url = URL.createObjectURL(
      new Blob([plain as BufferSource], { type: mediaMime(mediaKind, fileName) }),
    );
    mediaUrlCache.set(mediaId, url);
    return url;
  })();
  mediaLoads.set(mediaId, load);
  load.catch(() => mediaLoads.delete(mediaId));
  return load;
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function VoicePlayer({ url, waveform, durationSec }: { url: string; waveform: number[]; durationSec: number }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(durationSec);
  const bars = waveform.length > 0 ? waveform : Array.from({ length: 32 }, (_, i) => 0.3 + ((i * 37) % 10) / 18);
  return (
    <div className="flex min-w-[220px] items-center gap-2.5 py-1">
      <button
        type="button"
        aria-label={playing ? "Pause voice message" : "Play voice message"}
        onClick={() => {
          const a = audioRef.current;
          if (!a) return;
          if (a.paused) void a.play();
          else a.pause();
        }}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand text-white"
      >
        {playing ? <Pause size={18} /> : <Play size={18} className="ml-0.5" />}
      </button>
      <div className="min-w-0 flex-1">
        <div
          className="flex h-8 cursor-pointer items-center gap-[2px]"
          onClick={(e) => {
            const a = audioRef.current;
            if (!a || !a.duration) return;
            const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
            a.currentTime = ((e.clientX - r.left) / r.width) * a.duration;
          }}
        >
          {bars.map((v, i) => (
            <span
              key={i}
              className={`w-[3px] shrink-0 rounded-full ${i / bars.length <= progress ? "bg-brand" : "bg-current opacity-35"}`}
              style={{ height: `${Math.max(12, Math.min(100, v * 100))}%` }}
            />
          ))}
        </div>
        <div className="text-[11px] opacity-80">{formatDuration(duration)}</div>
      </div>
      <audio
        ref={audioRef}
        src={url}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setProgress(0);
        }}
        onLoadedMetadata={(e) => {
          const d = (e.target as HTMLAudioElement).duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => {
          const a = e.target as HTMLAudioElement;
          if (a.duration > 0) setProgress(a.currentTime / a.duration);
        }}
      />
    </div>
  );
}

export function MediaView({
  msg,
  token,
  localUrl,
  onViewed,
  onRetry,
  screenProtect = false,
}: {
  msg: ChatMessage;
  token: string;
  localUrl?: string;
  onViewed?: (msg: ChatMessage) => void;
  onRetry?: (msg: ChatMessage) => void;
  screenProtect?: boolean;
}) {
  const media = msg.media!;
  const [url, setUrl] = useState<string | null>(localUrl ?? mediaUrlCache.get(media.mediaId) ?? null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [lightbox, setLightbox] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const isDocument = media.mediaKind === "document";

  const startLoad = () => {
    if (url || loading) return;
    if (!media.material) {
      setError("Couldn't decrypt this media.");
      return;
    }
    setLoading(true);
    setError("");
    loadMediaUrl(token, msg)
      .then((u) => setUrl(u))
      .catch(() => setError("Couldn't load this media."))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (!isDocument && media.state !== "uploading") startLoad();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media.mediaId, media.material, media.state]);

  if (media.state === "uploading") {
    return (
      <div className="flex items-center gap-2 py-2 text-[13px] opacity-85">
        <Loader2 size={16} className="animate-spin" /> Sending {mediaLabel(media.mediaKind).toLowerCase()}…
      </div>
    );
  }
  if (media.state === "failed") {
    return (
      <div className="flex items-center gap-2 py-2 text-[13px]">
        <span>Couldn't send this {mediaLabel(media.mediaKind).toLowerCase()}.</span>
        {onRetry && (
          <button
            type="button"
            onClick={() => onRetry(msg)}
            className="inline-flex items-center gap-1 rounded-full bg-brand px-2.5 py-1 font-semibold text-white"
          >
            <RotateCcw size={13} /> Retry
          </button>
        )}
      </div>
    );
  }
  if (media.viewOnce && media.viewed) {
    return <div className="py-1 text-[13px] italic opacity-75">View once · Opened</div>;
  }
  if (media.viewOnce && !revealed) {
    return (
      <button
        type="button"
        onClick={() => setRevealed(true)}
        className="flex items-center gap-2 rounded-[12px] bg-black/10 px-3 py-2.5 text-[13px] font-semibold"
      >
        <Eye size={16} /> View once — tap to view
      </button>
    );
  }
  if (error) {
    return (
      <div className="flex items-center gap-2 py-1 text-[13px]">
        <span>{error}</span>
        <button type="button" onClick={startLoad} className="font-semibold underline">
          Retry
        </button>
      </div>
    );
  }
  if (!url) {
    return isDocument ? (
      <button
        type="button"
        onClick={startLoad}
        className="flex items-center gap-2.5 py-1 text-left"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-brand/15 text-brand">
          {loading ? <Loader2 size={18} className="animate-spin" /> : <File size={18} />}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[14px] font-semibold">{media.fileName || "Document"}</span>
          <span className="block text-[12px] opacity-75">{loading ? "Downloading…" : "Tap to download"}</span>
        </span>
      </button>
    ) : (
      <div className="flex items-center gap-2 py-3 text-[13px] opacity-85">
        <Loader2 size={16} className="animate-spin" /> Loading {mediaLabel(media.mediaKind).toLowerCase()}…
      </div>
    );
  }

  const doneButton = media.viewOnce ? (
    <button
      type="button"
      onClick={() => onViewed?.(msg)}
      className="mt-1.5 rounded-full bg-black/10 px-3 py-1 text-[12px] font-semibold"
    >
      Done
    </button>
  ) : null;

  if (media.mediaKind === "voice") {
    let waveform = media.waveform ?? [];
    let duration = media.durationSec ?? 0;
    if (media.material) {
      try {
        const extras = parseMediaMaterial(media.material);
        if (waveform.length === 0) waveform = extras.waveform;
        if (!duration) duration = extras.durationSec;
      } catch {
        // Material already decrypted the bytes; extras are optional.
      }
    }
    return (
      <div>
        <VoicePlayer url={url} waveform={waveform} durationSec={duration} />
        {doneButton}
      </div>
    );
  }
  if (media.mediaKind === "video") {
    return (
      <div>
        <video src={url} controls playsInline preload="metadata" className="max-h-[320px] w-full rounded-[12px]" />
        {!screenProtect && (
          <a
            href={url}
            download={media.fileName || "video.mp4"}
            className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-black/10 px-3 py-1 text-[12px] font-semibold"
          >
            <Download size={13} /> Download
          </a>
        )}
        {doneButton}
      </div>
    );
  }
  if (isDocument) {
    // The icon matches the file itself (v1.4.42): an APK
    // wears a phone, a PDF a document, and so on — on a
    // white disc so it reads on both bubble colours.
    const ext = (media.fileName || "").split(".").pop()?.toLowerCase() ?? "";
    const fileIcon =
      ext === "apk" ? { Icon: Smartphone, color: "#3ddc84" }
      : ext === "pdf" ? { Icon: FileText, color: "#e53935" }
      : ["zip", "rar", "7z", "tar", "gz"].includes(ext) ? { Icon: Archive, color: "#f59e0b" }
      : ["doc", "docx", "txt", "md", "rtf"].includes(ext) ? { Icon: FileText, color: "#2563eb" }
      : ["xls", "xlsx", "csv"].includes(ext) ? { Icon: FileSpreadsheet, color: "#16a34a" }
      : ["ppt", "pptx"].includes(ext) ? { Icon: Presentation, color: "#ea580c" }
      : ["mp3", "wav", "ogg", "m4a", "flac"].includes(ext) ? { Icon: Music, color: "#9333ea" }
      : ["mp4", "mkv", "webm", "mov"].includes(ext) ? { Icon: Film, color: "#db2777" }
      : ["jpg", "jpeg", "png", "gif", "webp"].includes(ext) ? { Icon: ImageIcon, color: "#0891b2" }
      : ["js", "ts", "kt", "py", "rs", "json", "html", "css"].includes(ext) ? { Icon: Code, color: "#475569" }
      : { Icon: File, color: "#64748b" };
    const { Icon, color } = fileIcon;
    return (
      <a href={url} download={media.fileName || "document"} className="flex items-center gap-2.5 py-1">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white shadow-sm">
          <Icon size={22} color={color} />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[14px] font-semibold">{media.fileName || "Document"}</span>
          <span className="block text-[12px] opacity-75">
            {ext ? `${ext.toUpperCase()} · ` : ""}Tap to save
          </span>
        </span>
      </a>
    );
  }
  // image | drawing
  return (
    <div>
      <button type="button" onClick={() => setLightbox(true)} className="block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={media.fileName || "Photo"} className="max-h-[320px] w-full rounded-[12px] object-cover" />
      </button>
      {doneButton}
      {lightbox && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/90 p-4" onClick={() => setLightbox(false)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt={media.fileName || "Photo"} className="max-h-full max-w-full object-contain" />
          <span className="absolute right-4 top-4 flex gap-2">
            {!screenProtect && (
              <a
                href={url}
                download={media.fileName || "photo.jpg"}
                aria-label="Download"
                title="Download"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white"
                onClick={(e) => e.stopPropagation()}
              >
                <Download size={20} />
              </a>
            )}
            <button
              type="button"
              aria-label="Close"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white"
              onClick={() => setLightbox(false)}
            >
              <X size={20} />
            </button>
          </span>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------- LinkActions ---
/** First link in a message, if any (v1.4.38). Trailing sentence
 * punctuation is not part of the link. */
export function firstLink(text: string): string | null {
  const m = /https?:\/\/[^\s<>"']+/.exec(text);
  if (!m) return null;
  return m[0].replace(/[).,!?;:'"\]]+$/, "");
}

/** A Tabut share link: /share/<room> with its password. */
export function isShareLink(url: string): boolean {
  return /\/share\/[A-Za-z0-9_-]+(?:\?p=|#)/.test(url);
}

/** Buttons under a message that contains a link (v1.4.38): a
 * share link gets Join share, any link gets Open + Copy — so a
 * link is one tap to use, never select-and-copy by hand. */
function LinkActions({ text, mine }: { text: string; mine: boolean }) {
  const [copied, setCopied] = useState(false);
  const url = firstLink(text);
  if (!url) return null;
  const share = isShareLink(url);
  const pill = mine
    ? "bg-white/20 text-white hover:bg-white/30"
    : "bg-brandcontainer text-brandsoft hover:bg-brand/20";
  async function copy() {
    try {
      await navigator.clipboard.writeText(url!);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked — the link text stays selectable.
    }
  }
  return (
    <span className="mt-2 flex flex-wrap gap-2">
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-bold transition-colors ${pill}`}
      >
        {share ? <MonitorUp size={15} /> : <ExternalLink size={15} />}
        {share ? "Join share" : "Open link"}
      </a>
      <button
        type="button"
        onClick={() => void copy()}
        className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-bold transition-colors ${pill}`}
      >
        {copied ? <Check size={15} /> : <Copy size={15} />}
        {copied ? "Copied" : "Copy"}
      </button>
    </span>
  );
}

// --------------------------------------------------------- MessageBubble ---
export function MessageBubble({
  msg,
  showSender = false,
  token = "",
  localUrl,
  onViewed,
  onRetry,
  onForward,
  onDelete,
  screenProtect = false,
}: {
  msg: ChatMessage;
  showSender?: boolean;
  token?: string;
  localUrl?: string;
  onViewed?: (msg: ChatMessage) => void;
  onRetry?: (msg: ChatMessage) => void;
  onForward?: (msg: ChatMessage) => void;
  onDelete?: (msg: ChatMessage) => void;
  screenProtect?: boolean;
}) {
  const reactionEmojis = msg.reactions ? Object.values(msg.reactions).filter(Boolean) : [];
  const canForward =
    Boolean(onForward) && !msg.deleted && !msg.encrypted && !screenProtect && !msg.media?.viewOnce;
  const canDelete = Boolean(onDelete) && !msg.deleted;
  return (
    <motion.div
      className={`group mb-0.5 flex items-end gap-1.5 ${msg.mine ? "justify-end" : "justify-start"}`}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
    >
      {msg.mine && (canForward || canDelete) && (
        <span className="flex shrink-0 flex-col gap-1 pb-1 opacity-70 transition-opacity md:opacity-0 md:group-hover:opacity-100">
          {canForward && (
            <button
              type="button"
              aria-label="Forward"
              title="Forward"
              onClick={() => onForward?.(msg)}
              className="flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-hover hover:text-ink"
            >
              <Forward size={17} />
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              aria-label="Delete"
              title="Delete"
              onClick={() => onDelete?.(msg)}
              className="flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-hover hover:text-danger"
            >
              <Trash2 size={16} />
            </button>
          )}
        </span>
      )}
      <div
        className={`relative max-w-[65%] rounded-[16px] px-3 py-2 text-body break-words shadow-sm ${
          msg.mine
            ? "rounded-tr-[4px] bg-bubblemine text-bubbleminetext"
            : "rounded-tl-[4px] bg-bubbletheirs text-ink"
        } ${msg.encrypted || msg.deleted ? "italic opacity-85" : ""} ${reactionEmojis.length ? "mb-2.5" : ""}`}
      >
        {showSender && !msg.mine && (
          <div className="mb-0.5 text-[13px] font-bold text-brandsoft">{msg.from}</div>
        )}
        {msg.deleted ? (
          <span className="flex items-center gap-1.5">
            <Ban size={14} className="shrink-0" />
            {msg.text}
          </span>
        ) : msg.media ? (
          <>
            <MediaView msg={msg} token={token} localUrl={localUrl} onViewed={onViewed} onRetry={onRetry} screenProtect={screenProtect} />
            {msg.text && msg.text !== mediaLabel(msg.media.mediaKind) && (
              <span className="mt-1 block whitespace-pre-wrap">{msg.text}</span>
            )}
          </>
        ) : msg.kind === "sticker" && stickerAsset(msg.text) ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={stickerAsset(msg.text)!} alt="Sticker" className="h-[140px] w-[140px] object-contain" />
        ) : parseContactCard(msg.text) ? (
          <span className="flex items-center gap-2.5 py-0.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand/15 text-brand">
              <User size={18} />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[14px] font-semibold">{parseContactCard(msg.text)!.name}</span>
              {parseContactCard(msg.text)!.phones.map((p) => (
                <a key={p} href={`tel:${p}`} className="block text-[13px] underline opacity-85">
                  {p}
                </a>
              ))}
            </span>
          </span>
        ) : (
          <>
            <span className="whitespace-pre-wrap">{msg.text}</span>
            {!msg.encrypted && <LinkActions text={msg.text} mine={msg.mine} />}
          </>
        )}
        {/* Meta row under the text, right-aligned — the
            phone's bubble style (v1.4.37): tiny lock when
            end-to-end encrypted, 24-hour time, circled ticks. */}
        <span className="mt-[2px] flex items-center justify-end gap-[3px] text-[11px] leading-none opacity-75">
          {msg.edited && !msg.deleted && <span className="text-[10px] opacity-85">edited</span>}
          {msg.e2ee && !msg.deleted && <Lock size={10} aria-label="End-to-end encrypted" />}
          {new Date(msg.ts).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false })}
          {msg.mine && <Ticks status={msg.status} />}
        </span>
        {reactionEmojis.length > 0 && !msg.deleted && (
          <span
            className={`absolute -bottom-2.5 flex items-center gap-0.5 rounded-full border border-line bg-card px-1.5 py-0.5 text-[12px] shadow-sm ${
              msg.mine ? "right-2" : "left-2"
            }`}
          >
            {[...new Set(reactionEmojis)].join("")}
            {reactionEmojis.length > 1 && <span className="text-[10px] text-muted">{reactionEmojis.length}</span>}
          </span>
        )}
      </div>
      {!msg.mine && (canForward || canDelete) && (
        <span className="flex shrink-0 flex-col gap-1 pb-1 opacity-70 transition-opacity md:opacity-0 md:group-hover:opacity-100">
          {canForward && (
            <button
              type="button"
              aria-label="Forward"
              title="Forward"
              onClick={() => onForward?.(msg)}
              className="flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-hover hover:text-ink"
            >
              <Forward size={17} />
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              aria-label="Delete"
              title="Delete"
              onClick={() => onDelete?.(msg)}
              className="flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-hover hover:text-danger"
            >
              <Trash2 size={16} />
            </button>
          )}
        </span>
      )}
    </motion.div>
  );
}

// ------------------------------------------------------------ FilterChip ---
export function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      whileTap={{ scale: 0.95 }}
      transition={{ duration: 0.15 }}
      className={`shrink-0 rounded-full border px-4 py-2 text-caption font-semibold ${
        active
          ? "border-brand bg-brand text-white"
          : "border-line bg-card text-muted"
      }`}
    >
      {children}
    </motion.button>
  );
}

// ------------------------------------------------------------ IconButton ---
export function IconButton({
  children,
  onClick,
  label,
  className = "",
}: {
  children: ReactNode;
  onClick?: () => void;
  label: string;
  className?: string;
}) {
  return (
    <motion.button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      whileTap={{ scale: 0.9 }}
      transition={{ duration: 0.15 }}
      className={`rounded-full p-2 text-muted hover:bg-hover ${className}`}
    >
      {children}
    </motion.button>
  );
}

// ------------------------------------------------------- Primary / Ghost ---
// Minimal on purpose: motion.button's prop types clash with React's
// HTMLAttributes on drag/animation handlers, so only the props these
// buttons actually take are listed here.
type BtnProps = {
  children: ReactNode;
  className?: string;
  type?: "button" | "submit" | "reset";
  disabled?: boolean;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  title?: string;
  "aria-label"?: string;
};

export function PrimaryButton({ children, className = "", ...rest }: BtnProps) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.97 }}
      transition={{ duration: 0.15 }}
      className={`flex h-[52px] items-center justify-center gap-2 rounded-full bg-brand px-6 text-body font-bold text-white disabled:opacity-55 ${className}`}
      {...rest}
    >
      {children}
    </motion.button>
  );
}

export function GhostButton({ children, className = "", ...rest }: BtnProps) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.97 }}
      transition={{ duration: 0.15 }}
      className={`flex h-[48px] items-center justify-center gap-2 rounded-full border border-brand px-5 text-body font-bold text-brand disabled:opacity-55 ${className}`}
      {...rest}
    >
      {children}
    </motion.button>
  );
}

// ------------------------------------------------------------ EmptyState ---
export function EmptyState({
  icon,
  title,
  text,
}: {
  icon: ReactNode;
  title: string;
  text?: string;
}) {
  return (
    <div className="flex flex-col items-center px-[8%] py-10 text-center">
      <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-card text-muted">
        {icon}
      </div>
      <p className="text-headline font-bold">{title}</p>
      {text && <p className="mt-1 text-body leading-relaxed text-muted">{text}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- Toggle ---
export function Toggle({
  on,
  onChange,
  label,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`relative h-8 w-[52px] shrink-0 rounded-full border p-0 ${
        on ? "border-brand bg-brand" : "border-line bg-surface"
      }`}
    >
      <motion.span
        className="absolute top-[3px] left-[3px] block h-[24px] w-[24px] rounded-full bg-white shadow"
        animate={{ x: on ? 20 : 0 }}
        transition={{ duration: 0.15 }}
      />
    </button>
  );
}

// ------------------------------------------------------------ SearchInput ---
export function SearchInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <div className="flex h-[56px] items-center gap-2 rounded-full bg-card px-4">
      <Search size={20} className="shrink-0 text-muted" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-full flex-1 bg-transparent text-body outline-none"
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onChange("")}
          className="text-muted"
        >
          <X size={18} />
        </button>
      )}
    </div>
  );
}

// ----------------------------------------------------------- SectionTitle ---
export function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <div className="px-[5%] pt-4 pb-1.5 text-caption font-bold text-brand">{children}</div>
  );
}

// ---------------------------------------------------------------- Spinner ---
export function Spinner({ label = "Loading…" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-muted" role="status">
      <Loader2 size={18} className="animate-spin" />
      {label}
    </span>
  );
}
