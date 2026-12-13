// Settings view — mirrors the phone's Settings screen (SettingsScreen.kt):
// profile card, APPEARANCE (Dark mode), CHAT (App lock), CALLS (Call timer,
// Instant delivery, call-token check), DEVICES (Link a device), ABOUT
// (Tabut v3.12.5, Developer Contact), ACCOUNT (Recovery words, Log out,
// Delete account). Phone-only rows say so plainly.
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  Check,
  ChevronRight,
  Clock,
  Info,
  KeyRound,
  Link2,
  LogOut,
  Moon,
  Pencil,
  Phone,
  Shield,
  Smartphone,
  Timer,
  Trash2,
  Zap,
} from "lucide-react";
import {
  ApiError,
  clearSession,
  deleteAccount,
  getCallToken,
  normalizeRecoveryWords,
  recoveryWordsError,
  recoveryWordsStatus,
  setRecoveryWords,
  type Profile,
  type Session,
} from "@/lib/tabut";
import { Avatar, GhostButton, Modal, PrimaryButton, Spinner, Toggle } from "@/components/ui";
import { EditProfileSheet } from "@/components/Sheets";
import { DevicesSheet } from "@/components/DevicesSheet";

export function SettingsView({
  session,
  profile,
  theme,
  onThemeChange,
  onLogout,
  onProfileUpdated,
  myDeviceId,
  onUnlinkedMyDevice,
  hideProfile = false,
}: {
  session: Session;
  profile: Profile | null;
  theme: "light" | "dark";
  onThemeChange: (t: "light" | "dark") => void;
  onLogout: () => void;
  onProfileUpdated: (s: Session, p: Profile) => void;
  /** This browser's device id (null until it is linked). */
  myDeviceId: string | null;
  /** Called when this browser's own device was unlinked here. */
  onUnlinkedMyDevice: () => void;
  /** Desktop: no profile section (user asked to drop it there). */
  hideProfile?: boolean;
}) {
  const router = useRouter();
  const [wordsSet, setWordsSet] = useState<boolean | null>(null);
  const [showWordsForm, setShowWordsForm] = useState(false);
  const [words, setWords] = useState("");
  const [wordsPassword, setWordsPassword] = useState("");
  const [wordsMsg, setWordsMsg] = useState("");
  const [wordsBusy, setWordsBusy] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [showDevices, setShowDevices] = useState(false);
  const [showLogout, setShowLogout] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [deleteWords, setDeleteWords] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [room, setRoom] = useState(`tabut-${session.username}`);
  const [tokenBusy, setTokenBusy] = useState(false);
  const [tokenResult, setTokenResult] = useState<string>("");

  useEffect(() => {
    recoveryWordsStatus(session.token)
      .then(setWordsSet)
      .catch(() => setWordsSet(null));
  }, [session.token]);

  async function saveWords() {
    const validation = recoveryWordsError(words);
    if (validation !== null) {
      setWordsMsg(validation);
      return;
    }
    if (!wordsPassword) {
      setWordsMsg("Enter your password to save the words.");
      return;
    }
    const w = normalizeRecoveryWords(words);
    setWordsBusy(true);
    setWordsMsg("");
    try {
      await setRecoveryWords(session.token, w, wordsPassword);
      setWordsSet(true);
      setWordsMsg("Recovery words saved.");
      setShowWordsForm(false);
      setWords("");
      setWordsPassword("");
    } catch (e) {
      setWordsMsg(e instanceof ApiError ? e.message : "Could not save the words.");
    } finally {
      setWordsBusy(false);
    }
  }

  async function checkCallToken() {
    setTokenBusy(true);
    setTokenResult("");
    try {
      const res = await getCallToken(session.token, room.trim() || `tabut-${session.username}`, session.username);
      setTokenResult(
        `LiveKit is configured. Token received for room “${room.trim()}”` +
          (res.url ? ` at ${res.url}` : "") +
          " — in-browser calling itself is v1.1 work; this only proves the server can mint a token.",
      );
    } catch (e) {
      setTokenResult(
        e instanceof ApiError
          ? `No call token: ${e.message} — calls are not configured on this server, or the room is invalid.`
          : "Could not reach the server.",
      );
    } finally {
      setTokenBusy(false);
    }
  }

  async function doDelete() {
    const w = deleteWords.trim();
    if (!w) {
      setDeleteError("Enter your recovery words to delete the account.");
      return;
    }
    setDeleteBusy(true);
    setDeleteError("");
    try {
      await deleteAccount(session.username, w);
      clearSession();
      router.push("/");
    } catch (e) {
      setDeleteError(e instanceof ApiError ? e.message : "Could not delete the account.");
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <div className="settings-view min-h-0 flex-1 overflow-y-auto bg-bg pb-8">
      {/* Profile (mobile only — desktop drops this section) */}
      {!hideProfile && (
        <div id="settings-profile" className="flex items-center gap-4 px-[5%] pt-6 pb-2">
          <Avatar username={session.username} displayName={profile?.display_name} size={72} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-headline font-bold">
              {profile?.display_name ?? session.username}
            </p>
            <p className="truncate text-caption text-muted">@{session.username}</p>
          </div>
          <button
            type="button"
            onClick={() => setShowEdit(true)}
            className="flex items-center gap-1.5 rounded-full bg-card px-4 py-2.5 text-caption font-bold text-brand"
          >
            <Pencil size={15} /> Edit
          </button>
        </div>
      )}

      {/* Appearance */}
      <p id="settings-appearance" className="px-[5%] pt-5 text-[13px] font-bold tracking-wide text-muted uppercase">
        Appearance
      </p>
      <div className="mx-[5%] mt-2 overflow-hidden rounded-[20px] bg-card">
        <div className="flex items-center gap-3.5 p-4">
          <Moon size={22} className="shrink-0 text-muted" />
          <span className="flex-1 text-body">Dark mode</span>
          <Toggle
            on={theme === "dark"}
            onChange={(v) => onThemeChange(v ? "dark" : "light")}
            label="Dark mode"
          />
        </div>
      </div>

      {/* Chat */}
      <p id="settings-chat" className="px-[5%] pt-5 text-[13px] font-bold tracking-wide text-muted uppercase">Chat</p>
      <div className="mx-[5%] mt-2 overflow-hidden rounded-[20px] bg-card">
        <div className="flex items-center gap-3.5 border-b border-line p-4">
          <Shield size={22} className="shrink-0 text-muted" />
          <span className="flex-1">
            <span className="block text-body">App lock</span>
            <span className="block text-caption text-muted">
              On your phone only — the web has no app lock. Lock your computer instead.
            </span>
          </span>
        </div>
        <div className="flex items-center gap-3.5 p-4">
          <Clock size={22} className="shrink-0 text-muted" />
          <span className="flex-1">
            <span className="block text-body">Disappearing messages</span>
            <span className="block text-caption text-muted">
              Timers are set per chat on your phone; the web shows the phone&apos;s messages as they arrive.
            </span>
          </span>
        </div>
      </div>

      {/* Calls */}
      <p id="settings-calls" className="px-[5%] pt-5 text-[13px] font-bold tracking-wide text-muted uppercase">Calls</p>
      <div className="mx-[5%] mt-2 overflow-hidden rounded-[20px] bg-card">
        <div className="flex items-center gap-3.5 border-b border-line p-4">
          <Timer size={22} className="shrink-0 text-muted" />
          <span className="flex-1">
            <span className="block text-body">Call timer</span>
            <span className="block text-caption text-muted">Phone only.</span>
          </span>
        </div>
        <div className="flex items-center gap-3.5 border-b border-line p-4">
          <Zap size={22} className="shrink-0 text-muted" />
          <span className="flex-1">
            <span className="block text-body">Instant delivery</span>
            <span className="block text-caption text-muted">Phone only.</span>
          </span>
        </div>
        <div className="p-4">
          <div className="flex items-center gap-3.5">
            <Phone size={22} className="shrink-0 text-muted" />
            <span className="flex-1 text-body">Check call setup</span>
          </div>
          <p className="mt-2 text-caption leading-relaxed text-muted">
            Ask the server for a LiveKit call token. A token only proves the server is configured —
            full in-browser calling is a later version and is not faked here.
          </p>
          <input
            className="mt-3 w-full rounded-[12px] border border-line bg-surface px-3.5 py-2.5 text-body outline-none focus:border-brand"
            value={room}
            onChange={(e) => setRoom(e.target.value)}
            placeholder="Room name"
          />
          <PrimaryButton onClick={() => void checkCallToken()} disabled={tokenBusy} className="mt-3 h-11 w-full text-caption">
            {tokenBusy ? "Checking…" : "Get call token"}
          </PrimaryButton>
          {tokenResult && (
            <p className="mt-3 rounded-[12px] bg-surface p-3 text-caption leading-relaxed text-muted">
              {tokenResult}
            </p>
          )}
        </div>
      </div>

      {/* Devices */}
      <p id="settings-devices" className="px-[5%] pt-5 text-[13px] font-bold tracking-wide text-muted uppercase">Devices</p>
      <div className="mx-[5%] mt-2 overflow-hidden rounded-[20px] bg-card">
        <button
          type="button"
          onClick={() => setShowDevices(true)}
          className="flex w-full items-center gap-3.5 p-4 text-left hover:bg-hover"
        >
          <Smartphone size={22} className="shrink-0 text-muted" />
          <span className="flex-1">
            <span className="block text-body">Link a device</span>
            <span className="block text-caption text-muted">See where you&apos;re logged in</span>
          </span>
          <ChevronRight size={20} className="text-muted" />
        </button>
      </div>

      {/* About */}
      <p id="settings-about" className="px-[5%] pt-5 text-[13px] font-bold tracking-wide text-muted uppercase">About</p>
      <div className="mx-[5%] mt-2 overflow-hidden rounded-[20px] bg-card">
        <div className="flex items-center gap-3.5 border-b border-line p-4">
          <Info size={22} className="shrink-0 text-muted" />
          <span className="flex-1 text-body">Tabut Web</span>
          <span className="text-caption text-muted">v1.1.2</span>
          <span className="rounded-full bg-success px-2.5 py-1 text-[11px] font-bold text-white">
            Latest
          </span>
        </div>
        <div className="flex items-center gap-3.5 border-b border-line p-4">
          <Smartphone size={22} className="shrink-0 text-muted" />
          <span className="flex-1">
            <span className="block text-body">Tabut app</span>
            <span className="block text-caption text-muted">
              v3.13.6 (phone screenshots v3.7.1)
            </span>
          </span>
        </div>
        <a
          href="https://masudibnbelat.vercel.app"
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-3.5 p-4 hover:bg-hover"
        >
          <Link2 size={22} className="shrink-0 text-muted" />
          <span className="flex-1 text-body">Developer Contact</span>
          <span className="text-caption text-muted">masudibnbelat.vercel.app</span>
        </a>
      </div>

      {/* Account */}
      <p id="settings-account" className="px-[5%] pt-5 text-[13px] font-bold tracking-wide text-muted uppercase">Account</p>
      <div className="mx-[5%] mt-2 overflow-hidden rounded-[20px] bg-card">
        <button
          type="button"
          onClick={() => setShowWordsForm((v) => !v)}
          className="flex w-full items-center gap-3.5 border-b border-line p-4 text-left hover:bg-hover"
        >
          <KeyRound size={22} className="shrink-0 text-muted" />
          <span className="flex-1 text-body">Recovery words</span>
          <span className="text-caption text-muted">
            {wordsSet === null ? <Spinner label="" /> : wordsSet ? "Set" : "Not set"}
          </span>
          <ChevronRight size={20} className="text-muted" />
        </button>
        {showWordsForm && (
          <div className="border-b border-line p-4">
            <p className="text-caption leading-relaxed text-muted">
              1–3 words you choose. They can reset your password and your Black Hole PIN from the
              phone app. Keep them somewhere safe — Tabut cannot recover them for you.
            </p>
            <input
              className="mt-3 w-full rounded-[12px] border border-line bg-surface px-3.5 py-2.5 text-body outline-none focus:border-brand"
              placeholder="Recovery words (e.g. apple river moon)"
              value={words}
              onChange={(e) => setWords(e.target.value)}
            />
            <input
              className="mt-2.5 w-full rounded-[12px] border border-line bg-surface px-3.5 py-2.5 text-body outline-none focus:border-brand"
              type="password"
              placeholder="Your Tabut password"
              autoComplete="current-password"
              value={wordsPassword}
              onChange={(e) => setWordsPassword(e.target.value)}
            />
            {wordsMsg && <p className="mt-2 text-caption text-muted">{wordsMsg}</p>}
            <PrimaryButton onClick={() => void saveWords()} disabled={wordsBusy} className="mt-3 h-11 w-full text-caption">
              {wordsBusy ? "Saving…" : "Save recovery words"}
            </PrimaryButton>
          </div>
        )}
        <button
          type="button"
          onClick={() => setShowLogout(true)}
          className="flex w-full items-center gap-3.5 border-b border-line p-4 text-left text-danger hover:bg-hover"
        >
          <LogOut size={22} className="shrink-0" />
          <span className="flex-1 text-body font-semibold">Log out</span>
        </button>
        <button
          type="button"
          onClick={() => setShowDelete(true)}
          className="flex w-full items-center gap-3.5 p-4 text-left text-danger hover:bg-hover"
        >
          <Trash2 size={22} className="shrink-0" />
          <span className="flex-1 text-body font-semibold">Delete account</span>
        </button>
      </div>

      <p className="mt-4 px-[5%] text-center text-micro leading-relaxed text-faint">
        <Bell size={12} className="mr-1 inline" />
        Notifications on the web are not wired yet — new messages appear here while this tab is
        open.
      </p>

      <EditProfileSheet
        open={showEdit}
        onClose={() => setShowEdit(false)}
        session={session}
        profile={profile}
        onSaved={onProfileUpdated}
      />
      <DevicesSheet
        open={showDevices}
        onClose={() => setShowDevices(false)}
        session={session}
        myDeviceId={myDeviceId}
        onUnlinkedMyDevice={onUnlinkedMyDevice}
      />

      <Modal open={showLogout} onClose={() => setShowLogout(false)} title="Log out?">
        <p className="text-body leading-relaxed text-muted">
          This clears the login on this browser. Your Tabut account and chats stay on the server
          and your phone.
        </p>
        <div className="mt-5 flex gap-2.5">
          <GhostButton onClick={() => setShowLogout(false)} className="flex-1">
            Cancel
          </GhostButton>
          <PrimaryButton
            className="flex-1 bg-danger!"
            onClick={() => {
              setShowLogout(false);
              onLogout();
            }}
          >
            Log out
          </PrimaryButton>
        </div>
      </Modal>

      <Modal open={showDelete} onClose={() => setShowDelete(false)} title="Delete account?">
        <p className="text-body leading-relaxed text-muted">
          This permanently deletes your Tabut account, chats and stories. Enter your recovery
          words to confirm — there is no undo.
        </p>
        <input
          className="mt-4 w-full rounded-[12px] border border-line bg-surface px-3.5 py-3 text-body outline-none focus:border-brand"
          placeholder="Your recovery words"
          value={deleteWords}
          onChange={(e) => setDeleteWords(e.target.value)}
        />
        {deleteError && <p className="mt-2 text-caption text-danger">{deleteError}</p>}
        <div className="mt-5 flex gap-2.5">
          <GhostButton onClick={() => setShowDelete(false)} className="flex-1">
            Cancel
          </GhostButton>
          <PrimaryButton
            className="flex-1 bg-danger!"
            onClick={() => void doDelete()}
            disabled={deleteBusy}
          >
            {deleteBusy ? "Deleting…" : "Delete forever"}
          </PrimaryButton>
        </div>
      </Modal>
    </div>
  );
}
