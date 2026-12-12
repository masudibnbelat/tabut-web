// Contact / group info panel — mirrors the phone's Profile screen
// (ProfileScreen.kt): big avatar, name, Auto-delete pill, round
// Message / Mute buttons, Buddy pill with the
// "Remove Buddy?" confirm, Chat section (Nick Name, Pinned
// messages, Show QR code). Mute and Nick Name are web-local.
"use client";

import { useEffect, useState } from "react";
import {
  Bell,
  BellOff,
  Check,
  Copy,
  MessageCircle,
  Pin,
  QrCode,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import {
  ApiError,
  addGroupMember,
  createGroupInvite,
  formatLastSeen,
  getGroup,
  getPresence,
  getProfile,
  inviteLink,
  leaveGroup,
  loadMuted,
  loadNicknames,
  renameGroup,
  saveMuted,
  saveNicknames,
  type ChatMeta,
  type Group,
  type Presence,
  type Profile,
  type Session,
} from "@/lib/tabut";
import { Avatar, GhostButton, IconButton, PrimaryButton, Spinner } from "@/components/ui";
import { QrModal } from "@/components/QrModal";
import { RemoveBuddySheet } from "@/components/Sheets";

export function InfoPanel({
  chat,
  session,
  isBuddy,
  onClose,
  onFocusComposer,
  onClearChat,
  onRemoveBuddy,
  requestSent,
  requestBusy,
  onSendRequest,
  onGroupLeft,
  onGroupRenamed,
}: {
  chat: ChatMeta;
  session: Session;
  isBuddy: boolean;
  onClose: () => void;
  onFocusComposer: () => void;
  onClearChat: () => void;
  onRemoveBuddy: (username: string) => void;
  requestSent: boolean;
  requestBusy: boolean;
  onSendRequest: () => void;
  onGroupLeft: (groupId: string) => void;
  onGroupRenamed: (groupId: string, name: string) => void;
}) {
  const isGroup = chat.kind === "group";
  const peer = chat.peerUsername ?? "";
  const [peerProfile, setPeerProfile] = useState<Profile | null>(null);
  const [presence, setPresence] = useState<Presence | null>(null);
  const [group, setGroup] = useState<Group | null>(null);
  const [loading, setLoading] = useState(true);
  const [nick, setNick] = useState("");
  const [muted, setMuted] = useState(false);
  const [showRemove, setShowRemove] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [rename, setRename] = useState("");
  const [addMember, setAddMember] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [inviteCopied, setInviteCopied] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    setLoading(true);
    setMsg("");
    setInviteCode("");
    if (isGroup) {
      setRename(chat.title);
      getGroup(session.token, chat.id.replace("group:", ""))
        .then(setGroup)
        .catch(() => setGroup(null))
        .finally(() => setLoading(false));
    } else {
      setNick(loadNicknames()[peer] ?? "");
      setMuted(loadMuted()[chat.id] ?? false);
      Promise.all([getProfile(peer), getPresence(peer)])
        .then(([p, pr]) => {
          setPeerProfile(p);
          setPresence(pr);
        })
        .catch(() => undefined)
        .finally(() => setLoading(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.id]);

  function saveNick(v: string) {
    setNick(v);
    const all = loadNicknames();
    if (v.trim()) all[peer] = v.trim();
    else delete all[peer];
    saveNicknames(all);
  }

  function toggleMute(v: boolean) {
    setMuted(v);
    const all = loadMuted();
    all[chat.id] = v;
    saveMuted(all);
  }

  async function doRename() {
    const n = rename.trim();
    if (!n || n === chat.title) return;
    try {
      await renameGroup(session.token, chat.id.replace("group:", ""), n);
      onGroupRenamed(chat.id.replace("group:", ""), n);
      setMsg("Group renamed.");
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : "Could not rename the group.");
    }
  }

  async function doAddMember() {
    const u = addMember.trim().toLowerCase();
    if (!u) return;
    try {
      await addGroupMember(session.token, chat.id.replace("group:", ""), u);
      setAddMember("");
      setMsg(`@${u} added to the group.`);
      const g = await getGroup(session.token, chat.id.replace("group:", ""));
      setGroup(g);
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : "Could not add that member.");
    }
  }

  async function doInvite() {
    try {
      const code = await createGroupInvite(session.token, chat.id.replace("group:", ""));
      setInviteCode(code);
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : "Could not create an invite.");
    }
  }

  async function doLeave() {
    try {
      await leaveGroup(session.token, chat.id.replace("group:", ""));
      onGroupLeft(chat.id.replace("group:", ""));
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : "Could not leave the group.");
    }
  }

  const displayName = isGroup
    ? group?.name ?? chat.title
    : peerProfile?.display_name ?? chat.title;
  const sub = isGroup
    ? `${group?.members.length ?? chat.memberCount ?? 0} members`
    : presence
      ? presence.online
        ? "Online"
        : formatLastSeen(presence.last_seen_at)
      : "";

  return (
    <aside className="flex h-full w-full flex-col overflow-y-auto border-l border-line bg-panel lg:w-[340px] lg:min-w-[300px]">
      <div className="flex items-center justify-between px-4 pt-4">
        <span className="text-caption font-bold text-muted">
          {isGroup ? "Group info" : "Contact info"}
        </span>
        <IconButton label="Close panel" onClick={onClose}>
          <X size={20} />
        </IconButton>
      </div>

      <div className="border-b border-line px-5 pt-3 pb-5 text-center">
        {loading ? (
          <Spinner label="Loading…" />
        ) : (
          <>
            <Avatar
              username={isGroup ? chat.id : peer}
              displayName={displayName}
              size={148}
            />
            <p className="mt-3 text-headline font-bold">{displayName}</p>
            <p className="mt-1 text-caption text-muted">{sub}</p>
            {!isGroup && (
              <div className="mt-3 flex justify-center">
                <span className="rounded-full bg-brandcontainer px-3.5 py-1.5 text-caption font-bold text-brandsoft">
                  Auto-delete · set on your phone
                </span>
              </div>
            )}
            {!isGroup && (
              <div className="mt-4 flex justify-center gap-5">
                <ActionCircle icon={<MessageCircle size={22} />} label="Message" onClick={onFocusComposer} />
                {/* No Audio/Video call circles on web (v1.4.12) — calls are phone-only. */}
                <ActionCircle
                  icon={muted ? <BellOff size={22} /> : <Bell size={22} />}
                  label={muted ? "Unmute" : "Mute"}
                  onClick={() => toggleMute(!muted)}
                />
              </div>
            )}
            {!isGroup && !isBuddy && (
              <div className="mt-4">
                <PrimaryButton
                  onClick={onSendRequest}
                  disabled={requestSent || requestBusy}
                  className="w-full"
                >
                  <UserPlus size={16} />
                  {requestSent
                    ? "Request sent"
                    : requestBusy
                      ? "Sending…"
                      : "Send friend request"}
                </PrimaryButton>
              </div>
            )}
            {!isGroup && isBuddy && (
              <div className="mt-4 flex justify-center">
                <button
                  type="button"
                  onClick={() => setShowRemove(true)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-brandcontainer px-3.5 py-2 text-caption font-bold text-brandsoft"
                >
                  <Check size={15} /> Buddy
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {!isGroup && (
        <div className="border-b border-line px-5 py-4">
          <h4 className="mb-2.5 text-[13px] font-bold tracking-wide text-muted uppercase">Chat</h4>
          <label className="mb-1.5 block text-[13px] font-semibold text-muted" htmlFor="nick-name">
            Nick Name
          </label>
          <input
            id="nick-name"
            className="w-full rounded-[12px] border border-line bg-surface px-3.5 py-2.5 text-body outline-none focus:border-brand"
            placeholder="Give them a nickname (web only)"
            value={nick}
            onChange={(e) => saveNick(e.target.value)}
          />
          <div className="mt-3.5 flex items-center gap-3">
            <Pin size={20} className="text-muted" />
            <span className="flex-1 text-body">Pinned messages</span>
            <span className="text-caption text-muted">No pinned messages</span>
          </div>
          <button
            type="button"
            onClick={() => setShowQr(true)}
            className="mt-3.5 flex w-full items-center gap-3 rounded-[12px] px-1 py-1 text-left hover:bg-hover"
          >
            <QrCode size={20} className="text-muted" />
            <span className="flex-1 text-body">Show QR code</span>
          </button>
        </div>
      )}

      {isGroup && group && (
        <div className="border-b border-line px-5 py-4">
          <h4 className="mb-2.5 text-[13px] font-bold tracking-wide text-muted uppercase">Group</h4>
          <label className="mb-1.5 block text-[13px] font-semibold text-muted" htmlFor="group-rename">
            Group name
          </label>
          <div className="flex gap-2">
            <input
              id="group-rename"
              className="min-w-0 flex-1 rounded-[12px] border border-line bg-surface px-3.5 py-2.5 text-body outline-none focus:border-brand"
              value={rename}
              maxLength={32}
              onChange={(e) => setRename(e.target.value)}
            />
            <GhostButton onClick={() => void doRename()} className="h-11 shrink-0 px-4 text-caption">
              Save
            </GhostButton>
          </div>
          <p className="mt-4 mb-2 text-body font-bold">Members ({group.members.length})</p>
          {group.members.map((m) => (
            <div key={m} className="flex items-center gap-2.5 py-1.5">
              <Avatar username={m} displayName={group.nicknames[m] ?? m} size={40} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body">{group.nicknames[m] ?? m}</span>
                <span className="block truncate text-caption text-muted">@{m}</span>
              </span>
            </div>
          ))}
          <div className="mt-3 flex gap-2">
            <input
              className="min-w-0 flex-1 rounded-[12px] border border-line bg-surface px-3.5 py-2.5 text-body outline-none focus:border-brand"
              placeholder="Add member by username"
              value={addMember}
              onChange={(e) => setAddMember(e.target.value)}
            />
            <GhostButton onClick={() => void doAddMember()} className="h-11 shrink-0 px-4 text-caption">
              Add
            </GhostButton>
          </div>
          {inviteCode ? (
            <div className="mt-3 rounded-[12px] bg-card p-3">
              <p className="text-caption text-muted">Invite code — share it, or scan the group QR:</p>
              <p className="mt-1 font-mono text-body break-all">{inviteCode}</p>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(`tabut://group-invite/${inviteCode}`);
                  setInviteCopied(true);
                  window.setTimeout(() => setInviteCopied(false), 2000);
                }}
                className="mt-2 inline-flex items-center gap-1.5 text-caption font-bold text-brand"
              >
                {inviteCopied ? <Check size={15} /> : <Copy size={15} />}
                {inviteCopied ? "Copied" : "Copy invite link"}
              </button>
            </div>
          ) : (
            <GhostButton onClick={() => void doInvite()} className="mt-3 h-11 w-full text-caption">
              <Users size={16} /> Create group invite
            </GhostButton>
          )}
          <button
            type="button"
            onClick={() => void doLeave()}
            className="mt-4 inline-flex items-center gap-2 text-body font-semibold text-danger"
          >
            <Trash2 size={18} /> Leave group
          </button>
        </div>
      )}

      {/* Clear chat lives at the end of the info panel (v1.4.14) —
          it used to sit in the chat header's 3-dot menu. */}
      <div className="px-5 py-4">
        <button
          type="button"
          onClick={onClearChat}
          className="flex w-full items-center gap-3 rounded-[12px] px-1 py-1 text-left text-danger hover:bg-hover"
        >
          <Trash2 size={20} />
          <span className="flex-1 text-body">Clear chat (this browser)</span>
        </button>
      </div>

      {msg && <p className="px-5 pb-4 text-caption text-muted">{msg}</p>}

      {!isGroup && (
        <>
          <QrModal
            open={showQr}
            onClose={() => setShowQr(false)}
            title={`@${peer}`}
            qrContent={inviteLink(peer)}
            copyText={inviteLink(peer)}
            note="Scan this in Tabut to open this contact."
          />
          <RemoveBuddySheet
            open={showRemove}
            onClose={() => setShowRemove(false)}
            username={peer}
            onRemove={() => onRemoveBuddy(peer)}
          />
        </>
      )}
    </aside>
  );
}

function ActionCircle({
  icon,
  label,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className="flex flex-col items-center gap-1.5 text-muted">
      <span className="flex h-[52px] w-[52px] items-center justify-center rounded-full bg-card text-ink">
        {icon}
      </span>
      <span className="text-micro font-semibold">{label}</span>
    </button>
  );
}
