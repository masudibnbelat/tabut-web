// Sheets — New chat, New group, Edit profile, Remove Buddy, Linked devices,
// and the "+" menu. All built on the shared Modal; copy strings match the
// phone app (SearchScreen.kt, GroupScreens.kt, SettingsScreen.kt,
// AccountSheets.kt, ProfileScreen.kt).
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  MessageCircle,
  Plus,
  QrCode,
  Share2,
  UserPlus,
  Users,
} from "lucide-react";
import {
  ApiError,
  createGroup,
  deleteAvatar,
  getProfile,
  inviteLink,
  joinGroupViaInvite,
  loadBuddies,
  setDisplayName,
  setUsername,
  uploadAvatar,
  userExists,
  validateUsername,
  type Buddy,
  type Profile,
  type Session,
} from "@/lib/tabut";
import {
  Avatar,
  GhostButton,
  Modal,
  PrimaryButton,
  SearchInput,
  Spinner,
} from "@/components/ui";
import { QrModal } from "@/components/QrModal";

// -------------------------------------------------------------- PlusMenu ---
export function PlusMenu({
  open,
  onClose,
  onNewChat,
  onNewGroup,
}: {
  open: boolean;
  onClose: () => void;
  onNewChat: () => void;
  onNewGroup: () => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title="New">
      <button
        type="button"
        className="mb-2.5 flex w-full items-center gap-3.5 rounded-[16px] bg-card p-4 text-left hover:bg-hover"
        onClick={() => {
          onClose();
          onNewChat();
        }}
      >
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-brandcontainer text-brandsoft">
          <MessageCircle size={22} />
        </span>
        <span>
          <span className="block text-row font-bold">New chat</span>
          <span className="block text-caption text-muted">Start a 1-1 chat with anyone</span>
        </span>
      </button>
      <button
        type="button"
        className="flex w-full items-center gap-3.5 rounded-[16px] bg-card p-4 text-left hover:bg-hover"
        onClick={() => {
          onClose();
          onNewGroup();
        }}
      >
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-brandcontainer text-brandsoft">
          <Users size={22} />
        </span>
        <span>
          <span className="block text-row font-bold">New group</span>
          <span className="block text-caption text-muted">Create a group with your people</span>
        </span>
      </button>
    </Modal>
  );
}

// ------------------------------------------------------------ NewChatSheet ---
export function NewChatSheet({
  open,
  onClose,
  session,
  onOpenChat,
}: {
  open: boolean;
  onClose: () => void;
  session: Session;
  onOpenChat: (username: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [looking, setLooking] = useState(false);
  const [found, setFound] = useState<Profile | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [lookupError, setLookupError] = useState("");
  const [showQr, setShowQr] = useState(false);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const myInvite = inviteLink(session.username);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setFound(null);
      setNotFound(false);
      setLookupError("");
    }
  }, [open ]);

  // Search runs by itself (SearchScreen.kt).
  useEffect(() => {
    const q = query.trim().toLowerCase();
    setFound(null);
    setNotFound(false);
    setLookupError("");
    if (timer.current) clearTimeout(timer.current);
    if (q.length < 3) return;
    timer.current = setTimeout(() => {
      setLooking(true);
      userExists(q)
        .then((exists) => {
          if (!exists) {
            setNotFound(true);
            return null;
          }
          return getProfile(q);
        })
        .then((p) => {
          if (p) setFound(p);
        })
        .catch((e) => setLookupError(e instanceof ApiError ? e.message : "Search failed."))
        .finally(() => setLooking(false));
    }, 500);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [query]);

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(myInvite);
    } catch {
      /* clipboard blocked */
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  async function shareInvite() {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: "Tabut", text: `Add me on Tabut: ${myInvite}`, url: myInvite });
        return;
      } catch {
        /* cancelled — fall through to copy */
      }
    }
    await copyInvite();
  }

  return (
    <Modal open={open} onClose={onClose} title="New chat">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="m-0! text-body font-bold">Find someone on Tabut</p>
        <button
          type="button"
          aria-label="Show my QR code"
          onClick={() => setShowQr(true)}
          className="rounded-full p-2 text-brand hover:bg-hover"
        >
          <QrCode size={24} />
        </button>
      </div>
      <p className="text-caption leading-relaxed text-muted">
        Type a username — search runs by itself. Your first message becomes a friend request.
      </p>
      <div className="mt-3">
        <SearchInput value={query} onChange={setQuery} placeholder="Search by username" />
      </div>
      <div className="mt-3">
        {looking && <Spinner label="Searching…" />}
        {notFound && (
          <p className="text-caption text-muted">
            No Tabut user named “{query.trim()}”. Check the spelling and try again.
          </p>
        )}
        {lookupError && <p className="text-caption text-danger">{lookupError}</p>}
        {found && (
          <button
            type="button"
            className="flex w-full items-center gap-3 rounded-[16px] bg-card p-3 text-left hover:bg-hover"
            onClick={() => {
              onClose();
              onOpenChat(found.username);
            }}
          >
            <Avatar username={found.username} displayName={found.display_name} size={48} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-row font-semibold">
                {found.display_name ?? found.username}
              </span>
              <span className="block truncate text-caption text-muted">@{found.username}</span>
            </span>
            <UserPlus size={20} className="shrink-0 text-brand" />
          </button>
        )}
      </div>

      <div className="mt-4 rounded-[16px] bg-card p-4">
        <p className="text-caption font-bold text-muted">YOUR INVITE LINK</p>
        <p className="mt-1.5 text-body break-all">{myInvite}</p>
        <div className="mt-3 flex gap-2.5">
          <GhostButton onClick={() => void copyInvite()} className="h-10 flex-1 px-3! text-caption">
            {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? "Copied" : "Copy link"}
          </GhostButton>
          <GhostButton onClick={() => void shareInvite()} className="h-10 flex-1 px-3! text-caption">
            <Share2 size={16} /> Share
          </GhostButton>
        </div>
      </div>

      <QrModal
        open={showQr}
        onClose={() => setShowQr(false)}
        title={`@${session.username}`}
        qrContent={myInvite}
        copyText={myInvite}
        note="Anyone who scans this can find you on Tabut."
      />
    </Modal>
  );
}

// ----------------------------------------------------------- NewGroupSheet ---
export function NewGroupSheet({
  open,
  onClose,
  session,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  session: Session;
  onCreated: (groupId: string) => void;
}) {
  const [name, setName] = useState("");
  const [memberQuery, setMemberQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinError, setJoinError] = useState("");
  const buddies = useMemo<Buddy[]>(() => (open ? loadBuddies() : []), [open]);

  const candidates = useMemo(() => {
    const q = memberQuery.trim().toLowerCase();
    return buddies.filter(
      (b) =>
        !q ||
        b.username.toLowerCase().includes(q) ||
        (b.displayName ?? "").toLowerCase().includes(q),
    );
  }, [buddies, memberQuery]);

  useEffect(() => {
    if (!open) {
      setName("");
      setMemberQuery("");
      setSelected([]);
      setError("");
      setInviteCode("");
      setJoinError("");
    }
  }, [open ]);

  function toggleMember(u: string) {
    setSelected((s) => (s.includes(u) ? s.filter((x) => x !== u) : [...s, u]));
  }

  async function create() {
    const n = name.trim();
    if (!n) {
      setError("Give the group a name (1–32 characters).");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const g = await createGroup(session.token, n, selected);
      onClose();
      onCreated(g.group_id);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not create the group.");
    } finally {
      setBusy(false);
    }
  }

  async function join() {
    const code = inviteCode.trim();
    if (!code) {
      setJoinError("Paste an invite code first.");
      return;
    }
    setJoinBusy(true);
    setJoinError("");
    try {
      const res = (await joinGroupViaInvite(session.token, code)) as {
        group_id?: string;
        groupId?: string;
      };
      const gid = res.group_id ?? res.groupId ?? "";
      onClose();
      if (gid) onCreated(gid);
      else window.location.reload();
    } catch (e) {
      setJoinError(e instanceof ApiError ? e.message : "Could not join with that code.");
    } finally {
      setJoinBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="New group">
      <label className="mb-1.5 block text-[13px] font-semibold text-muted" htmlFor="group-name">
        Group name
      </label>
      <input
        id="group-name"
        className="w-full rounded-[12px] border border-line bg-surface px-3.5 py-3 text-body outline-none focus:border-brand"
        placeholder="e.g. Family"
        maxLength={32}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <p className="mt-4 mb-2 text-body font-bold">Members</p>
      <SearchInput value={memberQuery} onChange={setMemberQuery} placeholder="Search contacts" />
      <div className="mt-2 max-h-[220px] overflow-y-auto">
        {candidates.length === 0 && (
          <p className="py-3 text-caption text-muted">
            No buddies match. Accept a friend request first — buddies you accept show up here.
            You can also type any username into the member list after creating the group.
          </p>
        )}
        {candidates.map((b) => (
          <button
            key={b.username}
            type="button"
            onClick={() => toggleMember(b.username)}
            className="flex w-full items-center gap-3 rounded-[12px] px-1 py-2 text-left hover:bg-hover"
          >
            <span
              className={`flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full border-2 text-white ${
                selected.includes(b.username) ? "border-brand bg-brand" : "border-faint"
              }`}
            >
              {selected.includes(b.username) && <Check size={14} />}
            </span>
            <Avatar username={b.username} displayName={b.displayName} size={44} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-row font-semibold">
                {b.displayName ?? b.username}
              </span>
              <span className="block truncate text-caption text-muted">@{b.username}</span>
            </span>
          </button>
        ))}
      </div>
      {selected.length > 0 && (
        <p className="mt-1 text-caption text-muted">{selected.length} selected</p>
      )}
      {error && <p className="mt-2 text-caption text-danger">{error}</p>}
      <PrimaryButton onClick={() => void create()} disabled={busy} className="mt-4 w-full">
        {busy ? "Creating…" : "Create group"}
      </PrimaryButton>

      <div className="mt-5 border-t border-line pt-4">
        <p className="text-body font-bold">Join with an invite</p>
        <p className="mt-1 text-caption leading-relaxed text-muted">
          Got a group invite code? Paste it here to join that group.
        </p>
        <input
          className="mt-2.5 w-full rounded-[12px] border border-line bg-surface px-3.5 py-3 text-body outline-none focus:border-brand"
          placeholder="Invite code"
          value={inviteCode}
          onChange={(e) => setInviteCode(e.target.value)}
        />
        {joinError && <p className="mt-2 text-caption text-danger">{joinError}</p>}
        <GhostButton onClick={() => void join()} disabled={joinBusy} className="mt-2.5 w-full">
          {joinBusy ? "Joining…" : "Join group"}
        </GhostButton>
      </div>
    </Modal>
  );
}

// -------------------------------------------------------- EditProfileSheet ---
export function EditProfileSheet({
  open,
  onClose,
  session,
  profile,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  session: Session;
  profile: Profile | null;
  onSaved: (nextSession: Session, nextProfile: Profile) => void;
}) {
  const [name, setName] = useState(profile?.display_name ?? "");
  const [username, setUsernameField] = useState(session.username);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoMsg, setPhotoMsg] = useState("");

  useEffect(() => {
    if (open) {
      setName(profile?.display_name ?? "");
      setUsernameField(session.username);
      setError("");
      setPhotoMsg("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open ]);

  async function save() {
    const cleanName = name.trim();
    const cleanUser = username.trim().toLowerCase();
    if (!cleanName || cleanName.length > 32) {
      setError("Name must be 1–32 characters.");
      return;
    }
    const uErr = validateUsername(cleanUser);
    if (uErr) {
      setError(uErr);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await setDisplayName(session.token, cleanName);
      let nextUsername = session.username;
      if (cleanUser !== session.username) {
        nextUsername = await setUsername(session.token, cleanUser);
      }
      const nextSession: Session = { ...session, username: nextUsername };
      onSaved(nextSession, {
        username: nextUsername,
        display_name: cleanName,
        has_avatar: profile?.has_avatar ?? false,
      });
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save your profile.");
    } finally {
      setBusy(false);
    }
  }

  async function changePhoto(file: File | undefined) {
    if (!file) return;
    setPhotoBusy(true);
    setPhotoMsg("");
    try {
      await uploadAvatar(session.token, file);
      setPhotoMsg("Photo updated.");
    } catch (e) {
      setPhotoMsg(e instanceof ApiError ? e.message : "Could not upload the photo.");
    } finally {
      setPhotoBusy(false);
    }
  }

  async function removePhoto() {
    setPhotoBusy(true);
    setPhotoMsg("");
    try {
      await deleteAvatar(session.token);
      setPhotoMsg("Photo removed.");
    } catch (e) {
      setPhotoMsg(e instanceof ApiError ? e.message : "Could not remove the photo.");
    } finally {
      setPhotoBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Edit profile">
      <div className="mb-4 flex items-center gap-4">
        <Avatar username={session.username} displayName={name || session.username} size={72} />
        <div className="flex flex-col gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-brand px-4 py-2 text-caption font-bold text-brand">
            {photoBusy ? "Uploading…" : "Change photo"}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              disabled={photoBusy}
              onChange={(e) => void changePhoto(e.target.files?.[0])}
            />
          </label>
          <button
            type="button"
            onClick={() => void removePhoto()}
            disabled={photoBusy}
            className="text-left text-caption font-semibold text-danger disabled:opacity-50"
          >
            Remove photo
          </button>
        </div>
      </div>
      {photoMsg && <p className="mb-3 text-caption text-muted">{photoMsg}</p>}

      <label className="mb-1.5 block text-[13px] font-semibold text-muted" htmlFor="edit-name">
        Name
      </label>
      <input
        id="edit-name"
        className="w-full rounded-[12px] border border-line bg-surface px-3.5 py-3 text-body outline-none focus:border-brand"
        value={name}
        maxLength={32}
        onChange={(e) => setName(e.target.value)}
      />
      <label
        className="mt-4 mb-1.5 block text-[13px] font-semibold text-muted"
        htmlFor="edit-username"
      >
        Username
      </label>
      <input
        id="edit-username"
        className="w-full rounded-[12px] border border-line bg-surface px-3.5 py-3 text-body outline-none focus:border-brand"
        value={username}
        onChange={(e) => setUsernameField(e.target.value.toLowerCase())}
      />
      <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
        4-32 lowercase letters, digits, dots or underscores.
      </p>
      {error && <p className="mt-2 text-caption text-danger">{error}</p>}
      <div className="mt-5 flex gap-2.5">
        <GhostButton onClick={onClose} className="flex-1">
          Cancel
        </GhostButton>
        <PrimaryButton onClick={() => void save()} disabled={busy} className="flex-1">
          {busy ? "Saving…" : "Save"}
        </PrimaryButton>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------- RemoveBuddySheet ---
export function RemoveBuddySheet({
  open,
  onClose,
  username,
  onRemove,
}: {
  open: boolean;
  onClose: () => void;
  username: string;
  onRemove: () => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title="Remove Buddy?">
      <p className="text-body leading-relaxed text-muted">
        @{username} will no longer be in your Buddy List.
      </p>
      <div className="mt-5 flex gap-2.5">
        <GhostButton onClick={onClose} className="flex-1">
          Cancel
        </GhostButton>
        <PrimaryButton
          className="flex-1 bg-danger!"
          onClick={() => {
            onRemove();
            onClose();
          }}
        >
          Remove Buddy
        </PrimaryButton>
      </div>
    </Modal>
  );
}
