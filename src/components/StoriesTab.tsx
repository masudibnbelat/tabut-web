// Stories — mirrors the phone's Stories screen (StoriesScreen.kt):
// "Add to story" card + "Your story" card, view counts are public,
// viewer NAMES are owner-only (GET /stories/:id/viewers).
// Text stories can be posted from the web (POST /stories, friends-only).
// Photo/video stories need the phone app — media upload is not in web v1.
// Encrypted stories (key_envelope set) cannot be read on the web.
"use client";

import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Camera, Eye, ImagePlus, Plus, Send, Trash2, X } from "lucide-react";
import {
  ApiError,
  createStory,
  deleteStory,
  fetchStoryMediaBlob,
  fetchStoryMediaBytes,
  formatTime,
  getStoriesFeed,
  getStoryViewers,
  mediaMime,
  uploadMedia,
  viewStory,
  type Session,
  type StoryItem,
} from "@/lib/tabut";
import { decryptMediaBytes, encryptMediaBytes, generateMediaMaterial, type E2eeClient } from "@/lib/e2ee";
import { Avatar, EmptyState, GhostButton, PrimaryButton, Spinner } from "@/components/ui";

export function StoriesPanel({
  session,
  e2ee,
  buddies,
}: {
  session: Session;
  e2ee: E2eeClient | null;
  buddies: string[];
}) {
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [composer, setComposer] = useState("");
  const [posting, setPosting] = useState(false);
  const [postMsg, setPostMsg] = useState("");
  const [viewer, setViewer] = useState<StoryItem | null>(null);
  const [postingMedia, setPostingMedia] = useState(false);

  // Seal a story for every buddy whose key is ready. A buddy
  // whose key is not ready yet (they have not opened Tabut
  // since signing up) is left out of this one story and named
  // in `skipped`, instead of blocking the whole post. Still
  // fail-closed per person: nobody gets a readable copy.
  async function sealStory(text: string, mediaKey?: string) {
    let remaining = [...new Set(buddies.map((b) => b.toLowerCase()))];
    const skipped: string[] = [];
    for (;;) {
      const { cipher, blockedBy } = await e2ee!.encryptGroup(remaining, text, { mediaKey, self: true });
      if (cipher) return { cipher, included: remaining, skipped };
      if (!blockedBy || !remaining.includes(blockedBy)) {
        return { cipher: null, included: [] as string[], skipped: [...skipped, ...remaining] };
      }
      skipped.push(blockedBy);
      remaining = remaining.filter((b) => b !== blockedBy);
      if (remaining.length === 0) return { cipher: null, included: [] as string[], skipped };
    }
  }

  function skippedNote(skipped: string[]) {
    if (skipped.length === 0) return "Story posted to Friends.";
    const names = skipped.map((s) => `@${s}`).join(", ");
    return `Story posted, but ${names} could not receive it yet — ask them to open Tabut once for future stories.`;
  }

  async function postMedia(file: File) {
    if (!e2ee) {
      setPostMsg("Encryption is not ready yet — wait a moment and try again.");
      return;
    }
    const kind = file.type.startsWith("video/") ? "video" : "photo";
    setPostingMedia(true);
    setPostMsg("");
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const material = generateMediaMaterial(file.name || (kind === "video" ? "story.mp4" : "story.webp"), 0, []);
      const { cipher, included, skipped } = await sealStory("", material);
      if (!cipher) {
        setPostMsg(
          skipped.length > 0
            ? `Could not encrypt for ${skipped.map((s) => `@${s}`).join(", ")} — ask them to open Tabut once, then try again. Story not posted.`
            : "This story could not be encrypted, so it was not posted.",
        );
        return;
      }
      const cipherBytes = await encryptMediaBytes(bytes, material);
      const mediaId = await uploadMedia(session.token, kind === "video" ? "video" : "image", cipherBytes);
      await createStory(session.token, { kind, text: "", keyEnvelope: cipher, mediaId, visibleTo: included });
      setPostMsg(skippedNote(skipped));
      refresh();
    } catch (e) {
      setPostMsg(e instanceof ApiError ? e.message : "Could not post the story.");
    } finally {
      setPostingMedia(false);
    }
  }

  const refresh = useCallback(() => {
    setLoading(true);
    getStoriesFeed(session.token)
      .then(setStories)
      .catch((e) => setError(e instanceof ApiError ? e.message : "Could not load stories."))
      .finally(() => setLoading(false));
  }, [session.token]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function post() {
    const text = composer.trim();
    if (!text) return;
    if (text.length > 200) {
      setPostMsg("Text stories are 1–200 characters.");
      return;
    }
    if (!e2ee) {
      setPostMsg("Encryption is not ready yet — wait a moment and try again.");
      return;
    }
    setPosting(true);
    setPostMsg("");
    try {
      // Encrypted story (v1.3.0): the text travels inside the
      // per-viewer envelope, the server stores ciphertext only.
      const { cipher, included, skipped } = await sealStory(text);
      if (!cipher) {
        setPostMsg(
          skipped.length > 0
            ? `Could not encrypt for ${skipped.map((s) => `@${s}`).join(", ")} — ask them to open Tabut once, then try again. Story not posted.`
            : "This story could not be encrypted, so it was not posted.",
        );
        setPosting(false);
        return;
      }
      await createStory(session.token, { kind: "text", text: "", keyEnvelope: cipher, visibleTo: included });
      setComposer("");
      setPostMsg(skippedNote(skipped));
      refresh();
    } catch (e) {
      setPostMsg(e instanceof ApiError ? e.message : "Could not post the story.");
    } finally {
      setPosting(false);
    }
  }

  const mine = stories.filter((s) => s.author_username === session.username);
  const others = stories.filter((s) => s.author_username !== session.username);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-[5%] pt-4 pb-8">
      {/* Add to story */}
      <div className="rounded-[20px] bg-card p-4">
        <div className="flex items-center gap-2.5">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-brandcontainer text-brandsoft">
            <Plus size={22} />
          </span>
          <p className="text-row font-bold">Add to story</p>
        </div>
        <textarea
          className="mt-3 w-full resize-none rounded-[12px] border border-line bg-surface px-3.5 py-3 text-body outline-none focus:border-brand"
          rows={2}
          maxLength={200}
          placeholder="Share a thought with Friends (200 characters)…"
          value={composer}
          onChange={(e) => setComposer(e.target.value)}
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="text-micro text-faint">
            {composer.length}/200 · Friends only · End-to-end encrypted.
          </span>
          <span className="flex shrink-0 items-center gap-2">
            <label className="flex h-10 cursor-pointer items-center gap-1.5 rounded-full bg-surface px-3.5 text-caption font-semibold text-muted hover:text-ink">
              <ImagePlus size={16} /> {postingMedia ? "Posting…" : "Photo / video"}
              <input
                type="file"
                accept="image/*,video/*"
                className="hidden"
                disabled={postingMedia}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void postMedia(f);
                }}
              />
            </label>
            <PrimaryButton
              onClick={() => void post()}
              disabled={posting || !composer.trim()}
              className="h-10 shrink-0 px-4 text-caption"
            >
              <Send size={16} /> {posting ? "Posting…" : "Post"}
            </PrimaryButton>
          </span>
        </div>
        {postMsg && <p className="mt-2 text-caption text-muted">{postMsg}</p>}
      </div>

      {/* Your story */}
      <p className="pt-5 pb-2 text-caption font-bold text-brand">Your story</p>
      {mine.length === 0 ? (
        <p className="rounded-[20px] bg-card p-4 text-caption leading-relaxed text-muted">
          Tap Add to story to post the first one.
        </p>
      ) : (
        <div className="flex gap-4 overflow-x-auto pb-1">
          {mine.map((s) => (
            <StoryBubble key={s.id} story={s} onClick={() => setViewer(s)} />
          ))}
        </div>
      )}

      {/* Feed */}
      <p className="pt-5 pb-2 text-caption font-bold text-brand">Stories</p>
      {loading ? (
        <Spinner label="Loading stories…" />
      ) : error ? (
        <p className="text-caption text-danger">{error}</p>
      ) : others.length === 0 ? (
        <EmptyState
          icon={<Camera size={28} />}
          title="No stories yet"
          text="Stories from your Friends will appear here. They disappear after 24 hours."
        />
      ) : (
        <div>
          {others.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setViewer(s)}
              className="flex w-full items-center gap-3 rounded-[16px] px-1 py-2.5 text-left hover:bg-hover"
            >
              <span className={`rounded-full border-[3px] p-[3px] ${s.viewed_by_me ? "border-line" : "border-brand"}`}>
                <Avatar
                  username={s.author_username}
                  displayName={s.author_display_name}
                  size={56}
                />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-row font-semibold">
                  {s.author_display_name ?? s.author_username}
                </span>
                <span className="block truncate text-caption text-muted">
                  {formatTime(s.created_at * 1000)}
                  {s.view_count !== undefined ? ` · ${s.view_count} views` : ""}
                  {s.key_envelope ? " · Encrypted" : ""}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}

      {viewer && (
        <StoryViewer
          story={viewer}
          session={session}
          e2ee={e2ee}
          onClose={() => setViewer(null)}
          onDeleted={() => {
            setViewer(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}

function StoryBubble({ story, onClick }: { story: StoryItem; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-[76px] shrink-0 flex-col items-center gap-1.5">
      <span className={`rounded-full border-[3px] p-[3px] ${story.viewed_by_me ? "border-line" : "border-brand"}`}>
        <Avatar username={story.author_username} displayName={story.author_display_name} size={56} />
      </span>
      <span className="w-full truncate text-center text-micro font-semibold">Your story</span>
    </button>
  );
}

function StoryViewer({
  story,
  session,
  e2ee,
  onClose,
  onDeleted,
}: {
  story: StoryItem;
  session: Session;
  e2ee: E2eeClient | null;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [mediaUrl, setMediaUrl] = useState("");
  const [mediaError, setMediaError] = useState("");
  const [viewers, setViewers] = useState<{ username: string }[] | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [openedText, setOpenedText] = useState<string | null>(null);
  const [decryptState, setDecryptState] = useState<"idle" | "working" | "failed">("idle");
  const isMine = story.author_username === session.username;
  const encrypted = Boolean(story.key_envelope);

  useEffect(() => {
    viewStory(session.token, story.id).catch(() => undefined);
    let alive = true;
    if (encrypted && story.key_envelope) {
      // Encrypted story (v1.3.0): open my envelope entry, then
      // decrypt the media bytes with the material inside.
      setDecryptState("working");
      void (async () => {
        try {
          if (!e2ee) throw new Error("e2ee not ready");
          const opened = await e2ee.decryptGroup(story.author_username, story.key_envelope!);
          if (!opened) throw new Error("no entry");
          if (!alive) return;
          setOpenedText(opened.text);
          if (story.media_url && opened.mediaKey) {
            const cipher = await fetchStoryMediaBytes(session.token, story.id);
            const plain = await decryptMediaBytes(cipher, opened.mediaKey);
            if (!alive) return;
            setMediaUrl(
              URL.createObjectURL(
                new Blob([plain as BufferSource], {
                  type: mediaMime(story.kind === "video" ? "video" : "image"),
                }),
              ),
            );
          }
          setDecryptState("idle");
        } catch {
          if (alive) setDecryptState("failed");
        }
      })();
    } else if (story.media_url) {
      fetchStoryMediaBlob(session.token, story.id)
        .then((url) => {
          if (alive) setMediaUrl(url);
        })
        .catch(() => {
          if (alive) setMediaError("Could not load this story's media.");
        });
    }
    return () => {
      alive = false;
    };
    if (isMine) {
      getStoryViewers(session.token, story.id)
        .then(setViewers)
        .catch(() => setViewers([]));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story.id]);

  async function remove() {
    setDeleting(true);
    try {
      await deleteStory(session.token, story.id);
      onDeleted();
    } catch {
      setDeleting(false);
    }
  }

  return (
    <AnimatePresence>
      <motion.div
        className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-black/94 p-5 text-white"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
      >
        <button
          type="button"
          aria-label="Close story"
          onClick={onClose}
          className="absolute top-4 right-5 rounded-full p-2 text-white hover:bg-white/10"
        >
          <X size={28} />
        </button>
        {encrypted && decryptState === "failed" ? (
          <div className="max-w-[520px] rounded-[24px] bg-card p-10 text-center">
            <ImagePlus size={40} className="mx-auto mb-3 text-muted" />
            <p className="text-headline font-bold">Encrypted story</p>
            <p className="mt-2 leading-relaxed text-muted">
              This story was sealed before web support — open it on your phone to read it. New
              stories open here too.
            </p>
          </div>
        ) : encrypted && decryptState === "working" ? (
          <Spinner label="Decrypting story…" />
        ) : story.kind === "text" ? (
          <div className="max-w-[520px] rounded-[24px] bg-brand p-10 text-center text-[24px] leading-relaxed font-semibold">
            {encrypted ? openedText : story.text}
          </div>
        ) : mediaUrl ? (
          story.kind === "video" ? (
            <video src={mediaUrl} controls autoPlay className="max-h-[70vh] max-w-[92vw] rounded-[20px]" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={mediaUrl} alt="Story" className="max-h-[70vh] max-w-[92vw] rounded-[20px]" />
          )
        ) : mediaError ? (
          <p className="text-body text-white/70">{mediaError}</p>
        ) : (
          <Spinner label="Loading story…" />
        )}
        <p className="mt-4 text-center text-body font-semibold">
          {story.author_display_name ?? story.author_username}
        </p>
        <p className="mt-1 flex items-center gap-1.5 text-caption text-white/60">
          <Eye size={15} /> {story.view_count ?? 0} views · {formatTime(story.created_at * 1000)}
        </p>
        {isMine && viewers !== null && (
          <p className="mt-2 max-w-[520px] text-center text-caption leading-relaxed text-white/60">
            Viewed by: {viewers.length === 0 ? "nobody yet" : viewers.map((v) => `@${v.username}`).join(", ")}
          </p>
        )}
        {isMine && (
          <GhostButton onClick={() => void remove()} disabled={deleting} className="mt-4 border-danger! text-danger!">
            <Trash2 size={16} /> {deleting ? "Deleting…" : "Delete story"}
          </GhostButton>
        )}
      </motion.div>
    </AnimatePresence>
  );
}
