"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  Bell,
  BellOff,
  Camera,
  Check,
  ChevronRight,
  Eye,
  Info,
  Lock,
  LogOut,
  MessageCircle,
  Mic,
  MonitorSmartphone,
  MonitorUp,
  Moon,
  Paperclip,
  Phone,
  Plus,
  Settings as SettingsIcon,
  ShieldAlert,
  Send,
  Square,
  Sun,
  Trash2,
  UserPlus,
  Users,
  Video,
  X,
} from "lucide-react";
import {
  ApiError,
  clearSession,
  decodeEnvelope,
  downloadMedia,
  encodeEnvelope,
  formatChatTime,
  formatLastSeen,
  getPresence,
  getProfile,
  listDevices,
  listMyGroups,
  loadBuddies,
  mediaLabel,
  loadDmChats,
  loadMessages,
  loadMuted,
  loadNicknames,
  loadRequests,
  loadScreenProtect,
  loadSession,
  newId,
  saveBuddies,
  saveDmChats,
  saveMessages,
  saveMuted,
  saveRequests,
  saveScreenProtect,
  saveSession,
  sendGroupMessage,
  uploadMedia,
  wsUrl,
  type Buddy,
  type BuddyRequest,
  type ChatMessage,
  type ChatMeta,
  type MediaInfo,
  type Group,
  type Presence,
  type Profile,
  type Session,
} from "@/lib/tabut";
import {
  E2eeClient,
  createServerE2eeApi,
  decryptMediaBytes,
  encryptMediaBytes,
  generateMediaMaterial,
  linkDevice,
  localStorageStore,
  parseMediaMaterial,
  type LinkState,
} from "@/lib/e2ee";
import {
  Avatar,
  ChatRow,
  EmptyState,
  FilterChip,
  GhostButton,
  IconButton,
  MessageBubble,
  Modal,
  PrimaryButton,
  SearchInput,
  SectionTitle,
  Spinner,
} from "@/components/ui";
import { InfoPanel } from "@/components/InfoPanel";
import { SettingsView } from "@/components/SettingsView";
import { StoriesPanel } from "@/components/StoriesTab";
import { SharePanel } from "@/components/SharePanel";
import { useShareHost } from "@/lib/share";
import { NewChatSheet, NewGroupSheet, PlusMenu } from "@/components/Sheets";
import { DevicesSheet } from "@/components/DevicesSheet";
import { InstallAppMenuItem } from "@/components/Pwa";
import { RecoveryWordsHomeGate } from "@/components/RecoveryWordsGate";
import { BlackHoleSheet, ShareSheet } from "@/components/ShareSheet";

type Tab = "chats" | "buddies" | "story" | "share" | "settings";
type Filter = "all" | "unread" | "people" | "group" | "buddies";
type BuddySub = "request" | "active" | "buddies";

const NOTE_CHAT: ChatMeta = {
  id: "note:self",
  kind: "note",
  title: "Note to self",
};

export default function HomePage() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">("dark");
  const [tab, setTab] = useState<Tab>("chats");
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [buddySearch, setBuddySearch] = useState("");
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [forwardMsg, setForwardMsg] = useState<ChatMessage | null>(null);
  const [forwardSearch, setForwardSearch] = useState("");
  const [deleteMsg, setDeleteMsg] = useState<ChatMessage | null>(null);
  const [screenProtectMap, setScreenProtectMap] = useState<Record<string, boolean>>(() => loadScreenProtect());
  const [groups, setGroups] = useState<Group[]>([]);
  const [dmChats, setDmChats] = useState<ChatMeta[]>(() => loadDmChats());
  const [buddies, setBuddies] = useState<Buddy[]>(() => loadBuddies());
  const [requests, setRequests] = useState<BuddyRequest[]>(() => loadRequests());
  const [buddySub, setBuddySub] = useState<BuddySub>("request");
  const [messages, setMessages] = useState<Record<string, ChatMessage[]>>({});
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  // Connection dot: green = online, yellow = connecting/retrying,
  // red = offline (browser offline, or reconnect backoff maxed out).
  const [wsState, setWsState] = useState<"online" | "connecting" | "offline">("connecting");
  const [composer, setComposer] = useState("");
  const [presence, setPresence] = useState<Presence | null>(null);
  // Presence for every DM peer in the list (v1.4.39): the green
  // active dot on avatars, polled like the header.
  const [presenceMap, setPresenceMap] = useState<Record<string, boolean>>({});
  const [typingFrom, setTypingFrom] = useState<string | null>(null);
  const [plusOpen, setPlusOpen] = useState(false);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const shareHost = useShareHost(session?.token ?? "");
  const [sendError, setSendError] = useState("");
  // Media (v1.2.0): instant local previews for own uploads, retry
  // payloads for failed sends, and the voice recorder.
  const [localMediaUrls, setLocalMediaUrls] = useState<Record<string, string>>({});
  const pendingMediaRef = useRef<
    Map<string, { peer: string; chatId: string; bytes: Uint8Array; fileName: string; kind: string; durationSec: number; waveform: number[] }>
  >(new Map());
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordStartRef = useRef(0);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordCancelledRef = useRef(false);
  const [recoveryWarning, setRecoveryWarning] = useState("");
  const [clearConfirm, setClearConfirm] = useState(false);
  const [booted, setBooted] = useState(false);
  // v1.0.1 — eye (Share / Black Hole, like the phone home screen) + share.
  const [shareOpen, setShareOpen] = useState(false);
  const [blackHoleOpen, setBlackHoleOpen] = useState(false);
  // v1.0.1 — people derived from group membership (buddies live on the phone).
  // v1.1.0 — this browser as a second device (server 1.5.0, E2EE).
  const e2eeRef = useRef<E2eeClient | null>(null);
  const [deviceState, setDeviceState] = useState<LinkState>({ status: "none", deviceId: null });
  const [requestBusy, setRequestBusy] = useState(false);
  const [requestSentTo, setRequestSentTo] = useState<Set<string>>(new Set());
  const [linkAttempt, setLinkAttempt] = useState(0);
  const [peerE2ee, setPeerE2ee] = useState<Record<string, boolean>>({});
  // ws frame id -> local message id (per-device sends and sync copies
  // each need their own id — the server dedups on id — so receipts
  // arrive under the frame id, not the local message id).
  const idMapRef = useRef<Map<string, string>>(new Map());

  const wsRef = useRef<WebSocket | null>(null);
  const idToUserRef = useRef<Map<string, string>>(new Map());
  const activeChatIdRef = useRef<string | null>(null);
  const groupsRef = useRef<Group[]>([]);
  const reconnectCountRef = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSentRef = useRef(0);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const eyeTapsRef = useRef<number[]>([]);
  const eyeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ---- session guard + theme ---------------------------------------------
  useEffect(() => {
    const s = loadSession();
    if (!s) {
      router.replace("/");
      return;
    }
    setSession(s);
    const savedTheme = localStorage.getItem("tabut.theme");
    if (savedTheme === "light" || savedTheme === "dark") setTheme(savedTheme);
    setBooted(true);
  }, [router]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("tabut.theme", theme);
  }, [theme]);

  // ---- initial data --------------------------------------------------------
  useEffect(() => {
    if (!session) return;
    getProfile(session.username)
      .then(setProfile)
      .catch(() => undefined);
    listMyGroups(session.token)
      .then(setGroups)
      .catch(() => undefined);
  }, [session]);

  useEffect(() => {
    saveDmChats(dmChats);
  }, [dmChats]);

  useEffect(() => {
    saveBuddies(buddies);
  }, [buddies]);

  useEffect(() => {
    saveRequests(requests);
  }, [requests]);

  // Heal stuck accepts (v1.4.35): a chat where I sent a friend
  // request and the peer already replied, but the buddy entry
  // never landed (the phone's buddy_accepted control was
  // ignored before this version). Runs once on load.
  useEffect(() => {
    const healed: string[] = [];
    for (const c of loadDmChats()) {
      const peer = c.peerUsername;
      if (!peer || peer === session?.username) continue;
      const msgs = loadMessages(c.id);
      const iRequested = msgs.some((m) => m.mine && m.kind === "request");
      const theyReplied = msgs.some((m) => !m.mine && m.kind !== "request");
      if (iRequested && theyReplied) healed.push(peer);
    }
    if (healed.length) {
      setBuddies((prev) => {
        const missing = healed.filter((u) => !prev.some((b) => b.username === u));
        return missing.length
          ? [...prev, ...missing.map((username) => ({ username, addedAt: Date.now() }))]
          : prev;
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- chat helpers --------------------------------------------------------
  const getChatMessages = useCallback((chatId: string): ChatMessage[] => {
    return messages[chatId] ?? loadMessages(chatId);
  }, [messages]);

  const appendMessage = useCallback((msg: ChatMessage) => {
    setMessages((prev) => {
      const list = [...(prev[msg.chatId] ?? loadMessages(msg.chatId)), msg];
      saveMessages(msg.chatId, list);
      return { ...prev, [msg.chatId]: list };
    });
  }, []);

  // Update one message in place (decrypted text arriving after the
  // placeholder, E2EE flag after the send) and persist the change.
  const updateMessageText = useCallback((chatId: string, id: string, patch: Partial<ChatMessage>) => {
    setMessages((prev) => {
      const list = prev[chatId] ?? loadMessages(chatId);
      const next = list.map((m) => (m.id === id ? { ...m, ...patch } : m));
      saveMessages(chatId, next);
      return { ...prev, [chatId]: next };
    });
  }, []);

  // Append only if no message with this id is already stored — a sync
  // copy re-uses the primary send's id on purpose (see syncPayload),
  // so a reconnect that replays it must not duplicate the message.
  const appendMessageDedup = useCallback((msg: ChatMessage) => {
    setMessages((prev) => {
      const list = [...(prev[msg.chatId] ?? loadMessages(msg.chatId))];
      if (list.some((m) => m.id === msg.id)) return prev;
      list.push(msg);
      saveMessages(msg.chatId, list);
      return { ...prev, [msg.chatId]: list };
    });
  }, []);

  const removeMessage = useCallback((chatId: string, id: string) => {
    setMessages((prev) => {
      const list = (prev[chatId] ?? loadMessages(chatId)).filter((m) => m.id !== id);
      saveMessages(chatId, list);
      return { ...prev, [chatId]: list };
    });
  }, []);

  // ---- message controls (v1.4.23): delete / react / edit ----------
  // Mirrors the phone: a control only applies to a message its
  // sender actually sent, and only when it arrived E2EE-sealed.
  const applyTombstone = useCallback(
    (chatId: string, targetId: string, sender: string) => {
      const target = loadMessages(chatId).find((m) => m.id === targetId);
      if (!target || target.from !== sender || target.deleted) return;
      updateMessageText(chatId, targetId, {
        deleted: true,
        text: `@${sender} deleted this message`,
        media: undefined,
        reactions: undefined,
        encrypted: false,
      });
    },
    [updateMessageText],
  );

  const applyReact = useCallback(
    (chatId: string, targetId: string, sender: string, emoji: string) => {
      const target = loadMessages(chatId).find((m) => m.id === targetId);
      if (!target || target.deleted) return;
      const reactions = { ...(target.reactions ?? {}) };
      if (emoji) reactions[sender] = emoji;
      else delete reactions[sender];
      updateMessageText(chatId, targetId, { reactions });
    },
    [updateMessageText],
  );

  const applyEdit = useCallback(
    (chatId: string, targetId: string, sender: string, text: string) => {
      const target = loadMessages(chatId).find((m) => m.id === targetId);
      if (!target || target.from !== sender || target.deleted || target.media) return;
      updateMessageText(chatId, targetId, { text, edited: true });
    },
    [updateMessageText],
  );

  const applyScreenProtect = useCallback((chatId: string, on: boolean) => {
    setScreenProtectMap((prev) => {
      const next = { ...prev, [chatId]: on };
      saveScreenProtect(next);
      return next;
    });
  }, []);

  // Ids of group messages I sent from this browser, recorded
  // synchronously at send time: the server echo can arrive
  // before React flushes the local append, and the echo
  // handler must still know the local copy is authoritative.
  const ownSentIdsRef = useRef<Set<string>>(new Set());
  // Text sends run one at a time behind the optimistic bubble
  // (v1.4.37): rapid messages keep their order and never race
  // the ratchet, while the composer stays free.
  const sendQueueRef = useRef<Promise<void>>(Promise.resolve());

  const touchChat = useCallback((meta: ChatMeta, lastMessage?: string) => {
    setDmChats((prev) => {
      const existing = prev.find((c) => c.id === meta.id);
      const next: ChatMeta = {
        ...(existing ?? meta),
        lastMessage: lastMessage ?? existing?.lastMessage,
        lastTs: Date.now(),
      };
      const rest = prev.filter((c) => c.id !== meta.id);
      return [next, ...rest];
    });
  }, []);

  const activeChat: ChatMeta | null = (() => {
    if (!activeChatId) return null;
    if (activeChatId === NOTE_CHAT.id) return NOTE_CHAT;
    const g = groups.find((x) => `group:${x.group_id}` === activeChatId);
    if (g) {
      return {
        id: `group:${g.group_id}`,
        kind: "group",
        title: g.name,
        memberCount: g.members.length,
      };
    }
    return dmChats.find((c) => c.id === activeChatId) ?? null;
  })();

  const activeMessages = activeChatId ? getChatMessages(activeChatId) : [];
  const activePeer = activeChat?.kind === "dm" ? activeChat.peerUsername ?? "" : "";
  const isBuddy = activePeer !== "" && buddies.some((b) => b.username === activePeer);
  const incomingRequest = activePeer !== "" ? requests.find((r) => r.username === activePeer) : undefined;
  const requestSent =
    activePeer !== "" &&
    (requestSentTo.has(activePeer) ||
      activeMessages.some((m) => m.mine && m.kind === "request"));

  useEffect(() => {
    activeChatIdRef.current = activeChatId;
  }, [activeChatId]);

  useEffect(() => {
    groupsRef.current = groups;
  }, [groups]);

  // ---- device identity (v1.1.0, gate removed v1.4.31) ---------------------
  // After a username+password login this browser registers as a
  // device and approves itself (holding the account's own token
  // already proves ownership), then goes straight to the chats —
  // no QR scan screen in between, phone or no phone. The landing
  // page QR remains the no-password way in.
  useEffect(() => {
    if (!session) return;
    if (!e2eeRef.current) {
      e2eeRef.current = new E2eeClient({
        store: localStorageStore(),
        api: createServerE2eeApi(session.token),
        myUsername: () => session.username,
      });
    }
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = async () => {
      const st = await linkDevice(e2eeRef.current!, session.token);
      if (!alive) return;
      setDeviceState(st);
      if (st.status === "waiting" || st.status === "error")
        timer = setTimeout(run, 3000);
      else if (st.status === "gone") timer = setTimeout(run, 1000);
    };
    void run();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [session, linkAttempt]);


  // ---- WebSocket -----------------------------------------------------------
  useEffect(() => {
    if (!session || deviceState.status !== "ready" || !deviceState.deviceId) return;
    let stopped = false;
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    const connect = () => {
      if (stopped) return;
      setWsState(navigator.onLine ? "connecting" : "offline");
      const ws = new WebSocket(wsUrl(session.token, deviceState.deviceId!));
      wsRef.current = ws;

      ws.onopen = () => {
        reconnectCountRef.current = 0;
        setWsState("online");
        pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "ping" }));
        }, 25000);
      };

      ws.onmessage = (ev) => {
        let frame: Record<string, unknown>;
        try {
          frame = JSON.parse(String(ev.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        const type = frame.type as string | undefined;
        if (type === "pong") return;

        if (type === "message") {
          const envelopeB64 = frame.envelope as string | undefined;
          const fromId = frame.from as string | undefined;
          const envId = frame.id as string | undefined;
          const isSync = frame.sync === true;
          if (!envelopeB64) return;
          const env = decodeEnvelope(envelopeB64);
          if (!env || !env.from) return;
          const sender = env.from;
          if (fromId) idToUserRef.current.set(fromId, sender);
          const kind = env.kind ?? "message";
          const rawText = typeof env.text === "string" ? env.text : "";
          const isWire =
            rawText.startsWith("e2ee1.") ||
            rawText.startsWith("e2ee2.") ||
            rawText.startsWith("e2ee3.");
          const msgId = (typeof env.mid === "string" && env.mid) || envId || newId();

          // Sync copy (v1.1.0): my own message, encrypted for this
          // device by another of my devices. The payload names the
          // real recipient, so it files as my sent message in that
          // 1-1 chat — never as an incoming message.
          if (isSync) {
            if (sender !== session.username) return;
            if (envId && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: "ack", id: envId }));
            }
            if (!isWire) return;
            void (async () => {
              try {
                const { text: plain } = await e2eeRef.current!.decryptFrom(sender, rawText);
                const payload = E2eeClient.parseSyncPayload(plain);
                if (!payload) return;
                const chatId = `dm:${payload.to}`;
                const syncMedia: MediaInfo | undefined =
                  payload.mediaId && payload.material
                    ? {
                        mediaId: payload.mediaId,
                        mediaKind: payload.mediaKind || payload.kind,
                        material: payload.material,
                      }
                    : undefined;
                if (syncMedia) {
                  try {
                    const extras = parseMediaMaterial(payload.material!);
                    syncMedia.fileName = extras.fileName || undefined;
                    syncMedia.durationSec = extras.durationSec || undefined;
                    syncMedia.waveform = extras.waveform.length ? extras.waveform : undefined;
                  } catch {
                    // Extras are optional; the bytes still decrypt.
                  }
                }
                appendMessageDedup({
                  id: payload.syncOf || envId || newId(),
                  chatId,
                  chatKind: "dm",
                  from: session.username,
                  text: payload.text,
                  kind: payload.kind,
                  ts: Date.now(),
                  mine: true,
                  status: "delivered",
                  e2ee: true,
                  media: syncMedia,
                });
                touchChat(
                  { id: chatId, kind: "dm", title: payload.to, peerUsername: payload.to },
                  syncMedia ? mediaLabel(syncMedia.mediaKind) : payload.text,
                );
              } catch {
                // Undecryptable sync copy — the other device may have
                // reset its keys. Leave it out rather than showing a
                // wrong placeholder for my own message.
              }
            })();
            return;
          }

          const isE2ee = isWire;
          const text = isE2ee
            ? "Encrypted message — open on your phone to read"
            : rawText;

          // Buddy request / accept are just envelope kinds (no server endpoint).
          if (kind === "request") {
            // Both sides asked (v1.4.35): a request arriving
            // while my own request to them is outstanding is
            // a mutual yes — connect instead of asking me to
            // accept a request I already answered by asking.
            if (
              sender !== session.username &&
              loadMessages(`dm:${sender}`).some((m) => m.mine && m.kind === "request")
            ) {
              setBuddies((prev) =>
                prev.some((b) => b.username === sender)
                  ? prev
                  : [...prev, { username: sender, addedAt: Date.now() }],
              );
              setRequests((prev) => prev.filter((r) => r.username !== sender));
              touchChat(
                { id: `dm:${sender}`, kind: "dm", title: sender, peerUsername: sender },
                "You are now buddies",
              );
            } else {
            setRequests((prev) => {
              if (prev.some((r) => r.username === sender)) return prev;
              return [{ username: sender, text, ts: Date.now() }, ...prev];
            });
            touchChat(
              { id: `dm:${sender}`, kind: "dm", title: sender, peerUsername: sender },
              "Friend request",
            );
            }
          } else if (kind === "accept") {
            setBuddies((prev) =>
              prev.some((b) => b.username === sender)
                ? prev
                : [...prev, { username: sender, addedAt: Date.now() }],
            );
            touchChat(
              { id: `dm:${sender}`, kind: "dm", title: sender, peerUsername: sender },
              "You are now buddies",
            );
          } else if (kind === "group" && env.group_id) {
            const chatId = `group:${env.group_id as string}`;
            // Group control frames (photo keys etc.) are not
            // chat messages — never render them. Delete /
            // react / edit / screen-protect controls are
            // applied (v1.4.23); the rest are ignored.
            if (env.media_kind === "control") {
              if (rawText.startsWith("e2eeg1.")) {
                void (async () => {
                  const opened = await e2eeRef.current?.decryptGroup(sender, rawText).catch(() => null);
                  if (!opened) return;
                  try {
                    const payload = JSON.parse(opened.text) as {
                      tabut_control?: unknown;
                      id?: unknown;
                      emoji?: unknown;
                      text?: unknown;
                      on?: unknown;
                    };
                    const targetId = typeof payload.id === "string" ? payload.id : "";
                    if (payload.tabut_control === "delete" && targetId) applyTombstone(chatId, targetId, sender);
                    else if (payload.tabut_control === "react" && targetId)
                      applyReact(chatId, targetId, sender, typeof payload.emoji === "string" ? payload.emoji : "");
                    else if (payload.tabut_control === "edit" && targetId && typeof payload.text === "string")
                      applyEdit(chatId, targetId, sender, payload.text);
                    else if (payload.tabut_control === "screen_protect")
                      applyScreenProtect(chatId, payload.on === true);
                  } catch {
                    // Not a JSON control payload — ignore.
                  }
                })();
              }
              // Receipts below still run.
            } else if (rawText.startsWith("e2eeg1.")) {
              // Encrypted group message (v1.3.0): store a
              // placeholder, decrypt my entry async, then patch
              // in the text and media material.
              const gMediaKind = typeof env.media_kind === "string" ? env.media_kind : "";
              const gMediaId = typeof env.media_id === "string" ? env.media_id : "";
              const hasMedia = Boolean(gMediaId) && ["image", "video", "voice", "document", "drawing"].includes(gMediaKind);
              // Did I already store this message locally at send
              // time? Then the local copy is authoritative over
              // the server echo (the echo carries no entry this
              // device can open — my self entries are sealed
              // for my other devices).
              const hadLocalCopy =
                ownSentIdsRef.current.has(msgId) ||
                loadMessages(chatId).some((m) => m.id === msgId);
              appendMessageDedup({
                id: msgId,
                chatId,
                chatKind: "group",
                from: sender,
                fromId,
                text: hasMedia ? mediaLabel(gMediaKind) : "Encrypted group message",
                kind,
                ts: Date.now(),
                mine: sender === session.username,
                status: sender === session.username ? "delivered" : undefined,
                encrypted: true,
                media: hasMedia
                  ? {
                      mediaId: gMediaId,
                      mediaKind: gMediaKind,
                      fileName: typeof env.file_name === "string" ? env.file_name : undefined,
                      durationSec: typeof env.duration_sec === "number" ? env.duration_sec : undefined,
                      waveform:
                        typeof env.waveform === "string"
                          ? env.waveform.split("").map((c) => (Number(c) || 0) / 9)
                          : undefined,
                    }
                  : undefined,
              });
              void (async () => {
                const opened = await e2eeRef.current?.decryptGroup(sender, rawText).catch(() => null);
                if (!opened && sender === session.username && hadLocalCopy) {
                  // My own echo: the local copy I appended at
                  // send time is authoritative.
                  return;
                }
                if (!opened && sender === session.username) {
                  // Sent from my phone by an app version that
                  // sealed no entry for this web device
                  // (pre-v3.14.4 group sends): there is nothing
                  // here this browser can decrypt, so say where
                  // it can be viewed instead of leaving a broken
                  // media bubble.
                  updateMessageText(chatId, msgId, {
                    text: hasMedia
                      ? `${mediaLabel(gMediaKind)} — open on your phone to view`
                      : "Encrypted group message — open on your phone to read",
                    media: undefined,
                  });
                  return;
                }
                if (!opened) {
                  updateMessageText(chatId, msgId, {
                    text: hasMedia
                      ? `${mediaLabel(gMediaKind)} — open on your phone to view`
                      : "Encrypted group message — open on your phone to read",
                    media: undefined,
                  });
                  return;
                }
                const patch: Partial<ChatMessage> = { encrypted: false, e2ee: true };
                if (hasMedia) {
                  patch.media = {
                    mediaId: gMediaId,
                    mediaKind: gMediaKind,
                    material: opened.mediaKey,
                    fileName: typeof env.file_name === "string" ? env.file_name : undefined,
                    durationSec: typeof env.duration_sec === "number" ? env.duration_sec : undefined,
                    waveform:
                      typeof env.waveform === "string"
                        ? env.waveform.split("").map((c) => (Number(c) || 0) / 9)
                        : undefined,
                  };
                  if (opened.mediaKey) {
                    try {
                      const extras = parseMediaMaterial(opened.mediaKey);
                      patch.media.fileName = patch.media.fileName || extras.fileName || undefined;
                      patch.media.durationSec = patch.media.durationSec || extras.durationSec || undefined;
                      patch.media.waveform = patch.media.waveform?.length
                        ? patch.media.waveform
                        : extras.waveform.length
                          ? extras.waveform
                          : undefined;
                    } catch {
                      // Extras optional.
                    }
                  }
                  patch.text = mediaLabel(gMediaKind);
                } else if (gMediaKind === "sticker") {
                  patch.kind = "sticker";
                  patch.text = opened.text;
                } else if (gMediaKind === "contact") {
                  patch.kind = "contact";
                  patch.text = opened.text;
                } else {
                  patch.text = opened.text;
                }
                updateMessageText(chatId, msgId, patch);
              })();
            } else {
              appendMessage({
                id: msgId,
                chatId,
                chatKind: "group",
                from: sender,
                fromId,
                text,
                kind,
                ts: Date.now(),
                mine: false,
                encrypted: isE2ee,
              });
            }
            if (!groupsRef.current.some((g) => `group:${g.group_id}` === chatId)) {
              // Unknown group arrived live — refresh the list.
              listMyGroups(session.token).then(setGroups).catch(() => undefined);
            }
          } else if (["image", "video", "voice", "document", "drawing"].includes(kind)) {
            // Media (v1.2.0): the envelope carries media_id +
            // media_key (the E2EE-sealed key material). Store
            // the message now; decrypt the material async and
            // patch it in — MediaView downloads + decrypts the
            // bytes when it renders.
            const chatId = `dm:${sender}`;
            const media: MediaInfo = {
              mediaId: typeof env.media_id === "string" ? env.media_id : "",
              mediaKind: typeof env.media_kind === "string" ? env.media_kind : kind,
              fileName: typeof env.file_name === "string" ? env.file_name : undefined,
              durationSec: typeof env.duration_sec === "number" ? env.duration_sec : undefined,
              waveform:
                typeof env.waveform === "string"
                  ? env.waveform.split("").map((c) => (Number(c) || 0) / 9)
                  : undefined,
              viewOnce: env.view_once === true,
            };
            appendMessageDedup({
              id: msgId,
              chatId,
              chatKind: "dm",
              from: sender,
              fromId,
              text: mediaLabel(media.mediaKind),
              kind,
              ts: Date.now(),
              mine: false,
              encrypted: !isE2ee && typeof env.media_key !== "string",
              e2ee: typeof env.media_key === "string",
              media,
            });
            touchChat(
              { id: chatId, kind: "dm", title: sender, peerUsername: sender },
              mediaLabel(media.mediaKind),
            );
            setDmChats((prev) =>
              prev.map((c) =>
                c.id === chatId && chatId !== activeChatIdRef.current
                  ? { ...c, unread: (c.unread ?? 0) + 1 }
                  : c,
              ),
            );
            if (typeof env.media_key === "string" && env.media_key) {
              const mediaKeyWire = env.media_key;
              void (async () => {
                try {
                  const { text: material } = await e2eeRef.current!.decryptFrom(sender, mediaKeyWire);
                  const extras = parseMediaMaterial(material);
                  updateMessageText(chatId, msgId, {
                    media: {
                      ...media,
                      material,
                      fileName: media.fileName || extras.fileName || undefined,
                      durationSec: media.durationSec || extras.durationSec || undefined,
                      waveform: media.waveform?.length ? media.waveform : extras.waveform.length ? extras.waveform : undefined,
                    },
                  });
                } catch {
                  // Material stays missing — MediaView says it
                  // could not decrypt instead of guessing.
                }
              })();
            }
          } else if (kind === "message" || kind === "sticker" || kind === "contact") {
            const chatId = `dm:${sender}`;
            // Replying to my friend request is an acceptance
            // (v1.4.35, same rule as the phone): if I sent this
            // peer a request and they are now talking to me,
            // they are my buddy — even if the accept control
            // was missed.
            if (
              sender !== session.username &&
              loadMessages(chatId).some((m) => m.mine && m.kind === "request")
            ) {
              setBuddies((prev) =>
                prev.some((b) => b.username === sender)
                  ? prev
                  : [...prev, { username: sender, addedAt: Date.now() }],
              );
            }
            appendMessage({
              id: msgId,
              chatId,
              chatKind: "dm",
              from: sender,
              fromId,
              text: kind === "sticker" ? "Sticker" : kind === "contact" ? "Contact" : text,
              kind,
              ts: Date.now(),
              mine: false,
              encrypted: isE2ee,
            });
            touchChat(
              { id: chatId, kind: "dm", title: sender, peerUsername: sender },
              kind === "sticker" ? "Sticker" : kind === "contact" ? "Contact" : text,
            );
            setDmChats((prev) =>
              prev.map((c) =>
                c.id === chatId && chatId !== activeChatIdRef.current
                  ? { ...c, unread: (c.unread ?? 0) + 1 }
                  : c,
              ),
            );
          } else if (kind === "delete" || kind === "react" || kind === "edit" || kind === "screen_protect") {
            // Message controls (v1.4.23): sealed like message
            // text; applied only when the decrypt succeeds.
            const chatId = `dm:${sender}`;
            if (isE2ee) {
              void (async () => {
                try {
                  const { text: plain } = await e2eeRef.current!.decryptFrom(sender, rawText);
                  const payload = JSON.parse(plain) as {
                    id?: unknown;
                    emoji?: unknown;
                    text?: unknown;
                    on?: unknown;
                    tabut_control?: unknown;
                  };
                  const targetId = typeof payload.id === "string" ? payload.id : "";
                  if (payload.tabut_control === "buddy_accepted") {
                    // The phone accepted my friend request
                    // (v1.4.35): it sends this encrypted control,
                    // not a kind:"accept" envelope — web ignored
                    // it, so the peer never became a buddy here
                    // and Active/Buddies stayed empty after an
                    // accept. Connect this side now.
                    setBuddies((prev) =>
                      prev.some((b) => b.username === sender)
                        ? prev
                        : [...prev, { username: sender, addedAt: Date.now() }],
                    );
                    setRequests((prev) => prev.filter((r) => r.username !== sender));
                    touchChat(
                      { id: chatId, kind: "dm", title: sender, peerUsername: sender },
                      "You are now buddies",
                    );
                  } else if (kind === "delete" && targetId) applyTombstone(chatId, targetId, sender);
                  else if (kind === "react" && targetId)
                    applyReact(chatId, targetId, sender, typeof payload.emoji === "string" ? payload.emoji : "");
                  else if (kind === "edit" && targetId && typeof payload.text === "string")
                    applyEdit(chatId, targetId, sender, payload.text);
                  else if (kind === "screen_protect") applyScreenProtect(chatId, payload.on === true);
                } catch {
                  // Undecryptable control — never guess-apply it.
                }
              })();
            }
            return;
          } else {
            // 'disappearing' and anything unknown — not rendered.
            return;
          }

          // E2EE 1-1 message (v1.1.0): the placeholder above keeps the
          // order while the decrypt runs; the real text replaces it
          // by id. A failure leaves the placeholder — the sender's
          // keys may have rotated, and guessing is worse than saying so.
          if (isE2ee && (kind === "message" || kind === "sticker" || kind === "contact")) {
            const chatId = `dm:${sender}`;
            void (async () => {
              try {
                const { text: plain } = await e2eeRef.current!.decryptFrom(sender, rawText);
                updateMessageText(chatId, msgId, { text: plain, encrypted: false, e2ee: true });
                setDmChats((prev) =>
                  prev.map((c) =>
                    c.id === chatId
                      ? {
                          ...c,
                          lastMessage:
                            kind === "sticker" ? "Sticker" : kind === "contact" ? "Contact" : plain,
                        }
                      : c,
                  ),
                );
              } catch {
                // Placeholder stays.
              }
            })();
          }

          // Receipts: ack + delivered back to the sender over the socket.
          if (envId) {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: "ack", id: envId }));
              ws.send(JSON.stringify({ type: "delivered", id: envId, to: sender }));
              if (activeChatIdRef.current === (kind === "group" ? `group:${env.group_id as string}` : `dm:${sender}`)) {
                ws.send(JSON.stringify({ type: "read", id: envId, to: sender }));
              }
            }
          }
          return;
        }

        if (type === "sent" || type === "queued") {
          const id = frame.id as string | undefined;
          if (!id) return;
          // Per-device sends and sync copies arrive under their own
          // frame id — map it back to the local message id.
          const localId = idMapRef.current.get(id) ?? id;
          setMessages((prev) => {
            const next = { ...prev };
            for (const chatId of Object.keys(next)) {
              next[chatId] = next[chatId].map((m) =>
                m.id === localId ? { ...m, status: type === "sent" ? "delivered" : "sent" } : m,
              );
            }
            return next;
          });
          return;
        }

        if (type === "delivered" || type === "read") {
          const id = frame.id as string | undefined;
          if (!id) return;
          const localId = idMapRef.current.get(id) ?? id;
          setMessages((prev) => {
            const next = { ...prev };
            for (const chatId of Object.keys(next)) {
              next[chatId] = next[chatId].map((m) =>
                m.id === localId ? { ...m, status: type } : m,
              );
            }
            return next;
          });
          return;
        }

        if (type === "typing") {
          const fromId = frame.from as string | undefined;
          const username = fromId ? idToUserRef.current.get(fromId) : undefined;
          if (username) {
            setTypingFrom(username);
            if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
            typingTimerRef.current = setTimeout(() => setTypingFrom(null), 4000);
          }
          return;
        }

        if (type === "recovery_warning") {
          setRecoveryWarning(String(frame.message ?? "A password recovery is pending on this account."));
          return;
        }
      };

      ws.onclose = () => {
        if (pingTimer) clearInterval(pingTimer);
        if (stopped) return;
        // A replaced socket (fresh connect already started) must
        // not schedule another reconnect.
        if (wsRef.current !== ws) return;
        // Yellow while early retries are in flight; red once the
        // backoff is maxed out (or the browser itself is offline).
        setWsState(
          !navigator.onLine || reconnectCountRef.current >= 4 ? "offline" : "connecting",
        );
        const delay = Math.min(30000, [1000, 2000, 5000, 10000, 30000][reconnectCountRef.current] ?? 30000);
        reconnectCountRef.current += 1;
        reconnectTimerRef.current = setTimeout(connect, delay);
      };

      ws.onerror = () => {
        // onclose follows — reconnect is handled there.
      };
    };

    const onBrowserOffline = () => setWsState("offline");
    const onBrowserOnline = () => {
      setWsState("connecting");
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      reconnectCountRef.current = 0;
      const cur = wsRef.current;
      if (!cur || cur.readyState === WebSocket.CLOSED) {
        connect();
      } else if (cur.readyState === WebSocket.CONNECTING) {
        // A socket stuck mid-connect through the outage: drop it
        // and start fresh (its onclose also schedules a retry,
        // but the timer above was just cleared, so reconnect now).
        cur.close();
        connect();
      }
    };
    window.addEventListener("offline", onBrowserOffline);
    window.addEventListener("online", onBrowserOnline);

    connect();
    return () => {
      stopped = true;
      window.removeEventListener("offline", onBrowserOffline);
      window.removeEventListener("online", onBrowserOnline);
      if (pingTimer) clearInterval(pingTimer);
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [session, deviceState.status, deviceState.deviceId, appendMessage, appendMessageDedup, touchChat, updateMessageText, applyTombstone, applyReact, applyEdit, applyScreenProtect]);

  // ---- E2EE state for the open dm (v1.1.0) ----------------------------------
  // Whether the peer has any linked device decides the lock in the
  // chat header — and whether the send below can encrypt at all.
  useEffect(() => {
    if (!session || !activePeer || !e2eeRef.current) return;
    let alive = true;
    e2eeRef.current
      .peerDevices(activePeer)
      .then((d) => {
        if (alive) setPeerE2ee((prev) => ({ ...prev, [activePeer]: d.length > 0 }));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [session, activePeer, deviceState.status]);

  // ---- presence for the open dm ---------------------------------------------
  useEffect(() => {
    if (!session || !activePeer) {
      setPresence(null);
      return;
    }
    let alive = true;
    const load = () => {
      getPresence(activePeer)
        .then((p) => {
          if (alive) setPresence(p);
        })
        .catch(() => undefined);
    };
    load();
    const t = setInterval(load, 30000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [session, activePeer]);

  // Presence for the chat list dots (v1.4.39).
  const dmPeersKey = [
    ...dmChats.filter((c) => c.kind === "dm" && c.peerUsername).map((c) => c.peerUsername as string),
    ...buddies.map((b) => b.username),
  ]
    .filter((v, i, a) => a.indexOf(v) === i)
    .sort()
    .join(",");
  useEffect(() => {
    if (!session || !dmPeersKey) return;
    let alive = true;
    const peers = dmPeersKey.split(",");
    const load = () => {
      for (const peer of peers) {
        getPresence(peer)
          .then((p) => {
            if (alive) setPresenceMap((m) => (m[peer] === p.online ? m : { ...m, [peer]: p.online }));
          })
          .catch(() => undefined);
      }
    };
    load();
    const t = setInterval(load, 20000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [session, dmPeersKey]);

  // ---- auto-scroll ----------------------------------------------------------
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [activeMessages.length, typingFrom]);

  // ---- sending --------------------------------------------------------------
  async function sendCurrent() {
    if (!session || !activeChat) return;
    const text = composer.trim();
    if (!text) return;
    setComposer("");
    setSendError("");

    if (activeChat.kind === "note") {
      appendMessage({
        id: newId(),
        chatId: NOTE_CHAT.id,
        chatKind: "note",
        from: session.username,
        text,
        kind: "message",
        ts: Date.now(),
        mine: true,
      });
      return;
    }

    if (activeChat.kind === "group") {
      const groupId = activeChat.id.replace("group:", "");
      const id = newId();
      const client = e2eeRef.current;
      if (!client || deviceState.status !== "ready") {
        setComposer(text);
        setSendError("Encryption is not ready yet — wait a moment and try again. Nothing was sent.");
        return;
      }
      const members = groups.find((g) => g.group_id === groupId)?.members ?? [];
      // The bubble lands at once (v1.4.37, like the phone):
      // encrypting for every member happens behind it, with a
      // clock tick until the frame is on its way. The local
      // copy is also what the server echo dedups against.
      ownSentIdsRef.current.add(id);
      appendMessage({
        id,
        chatId: activeChat.id,
        chatKind: "group",
        from: session.username,
        text,
        kind: "group",
        ts: Date.now(),
        mine: true,
        status: "pending",
        e2ee: true,
      });
      const chatId = activeChat.id;
      const runGroup = async () => {
        const { cipher, blockedBy } = await client.encryptGroup(members, text, { self: true });
        if (!cipher) {
          removeMessage(chatId, id);
          setComposer(text);
          setSendError(
            blockedBy
              ? `Could not encrypt for @${blockedBy} — ask them to open Tabut once, then try again. Message not sent.`
              : "This message could not be encrypted for every group member, so it was not sent.",
          );
          return;
        }
        try {
          await sendGroupMessage(session.token, groupId, cipher, undefined, id);
          updateMessageText(chatId, id, { status: "sent" });
        } catch (e) {
          removeMessage(chatId, id);
          setComposer(text);
          setSendError(e instanceof ApiError ? e.message : "Could not send the message.");
          if (e instanceof ApiError && e.status === 401) handleExpired();
        }
      };
      sendQueueRef.current = sendQueueRef.current.then(runGroup, runGroup);
      return;
    }

    // 1-1: first message to a non-buddy is a friend request (kind 'request').
    const peer = activeChat.peerUsername ?? "";
    // Replying to someone who asked me is an acceptance
    // (v1.4.35, same as the phone): the reply goes as a
    // normal message and both sides connect — before this
    // the reply itself became another friend request and
    // neither side ever turned into buddies.
    const replyAccepts = !isBuddy && Boolean(incomingRequest);
    const kind = isBuddy || replyAccepts ? "message" : "request";
    const id = newId();
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setSendError("Not connected — the message was not sent. Wait for the connection and try again.");
      return;
    }
    // The bubble lands at once (v1.4.37, like the phone).
    // Before this it waited for the whole send — device-list
    // fetches, per-device encrypt, sync copies — so every
    // message appeared seconds late. A clock tick shows
    // until the frame is on its way; sends queue in order.
    ownSentIdsRef.current.add(id);
    appendMessage({
      id,
      chatId: activeChat.id,
      chatKind: "dm",
      from: session.username,
      text,
      kind,
      ts: Date.now(),
      mine: true,
      status: "pending",
    });
    touchChat(activeChat, text);
    const chatId = activeChat.id;
    const runDm = async () => {
      const outcome = await sendDm(peer, kind, text, id, ws);
      if (outcome === "failed") {
        removeMessage(chatId, id);
        setComposer(text);
        setSendError(
          `Could not encrypt for @${peer} — their device keys are unavailable right now. Nothing was sent. Try again in a moment.`,
        );
        return;
      }
      updateMessageText(chatId, id, { status: "sent", e2ee: outcome === "e2ee" });
    };
    sendQueueRef.current = sendQueueRef.current.then(runDm, runDm);
    if (replyAccepts) {
      setBuddies((prev) =>
        prev.some((b) => b.username === peer)
          ? prev
          : [...prev, { username: peer, addedAt: Date.now() }],
      );
      setRequests((prev) => prev.filter((r) => r.username !== peer));
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: "send",
            to: peer,
            envelope: encodeEnvelope({ from: session.username, kind: "accept", text: "" }),
            id: newId(),
          }),
        );
      }
    }
  }

  /**
   * Send a 1-1 message (v1.1.0).
   * - Peer has linked devices: encrypt once per device (X3DH init on
   *   the first message to that device, ratchet after) and send one
   *   frame per device with to_device. Then send sync copies to my
   *   own other devices (to_device + sync:true, each with its own
   *   id — the server dedups on id). Returns "e2ee".
   * - Peer has no devices (old phone app): the legacy plaintext
   *   envelope, exactly as v1.0.1 — labelled NOT E2EE in the UI.
   *   There is no bundle to encrypt to, and the web cannot run X3DH
   *   against the phone's legacy identity (its DH1 needs the phone's
   *   identity key — see README). Returns "plain".
   * - Peer has devices but every encrypt failed: send nothing.
   *   Plaintext must never silently replace E2EE. Returns "failed".
   */
  async function sendDm(
    peer: string,
    kind: string,
    text: string,
    localId: string,
    ws: WebSocket,
  ): Promise<"e2ee" | "plain" | "failed"> {
    const client = e2eeRef.current;
    if (client && deviceState.status === "ready") {
      try {
        const devices = await client.peerDevices(peer);
        if (devices.length > 0) {
          let sent = 0;
          for (const d of devices) {
            try {
              const wire = await client.encryptForWithRecovery(peer, d.device_id, text);
              const frameId = newId();
              idMapRef.current.set(frameId, localId);
              ws.send(
                JSON.stringify({
                  type: "send",
                  to: peer,
                  to_device: d.device_id,
                  envelope: encodeEnvelope({ from: session!.username, kind, text: wire, mid: localId }),
                  id: frameId,
                }),
              );
              sent++;
            } catch {
              // That device misses this message; its owner reads it
              // on another device, and the next message retries.
            }
          }
          if (sent === 0) return "failed";
          // Sync copies to my own other devices — best effort; the
          // primary send already went out.
          try {
            const mine = await listDevices(session!.token);
            const myId = client.getDeviceRecord()?.device_id;
            for (const d of mine) {
              if (!d.approved || d.device_id === myId) continue;
              try {
                const payload = E2eeClient.syncPayload(peer, kind, text, localId);
                const wire = await client.encryptFor(session!.username, d.device_id, d.public_key, payload);
                const frameId = newId();
                idMapRef.current.set(frameId, localId);
                ws.send(
                  JSON.stringify({
                    type: "send",
                    to: session!.username,
                    to_device: d.device_id,
                    envelope: encodeEnvelope({ from: session!.username, kind: "message", text: wire, mid: localId }),
                    sync: true,
                    id: frameId,
                  }),
                );
              } catch {
                // One device missing a sync copy is not fatal.
              }
            }
          } catch {
            // Sync is best-effort.
          }
          return "e2ee";
        }
      } catch {
        return "failed";
      }
    }
    ws.send(
      JSON.stringify({
        type: "send",
        to: peer,
        envelope: encodeEnvelope({ from: session!.username, kind, text }),
        id: localId,
      }),
    );
    return "plain";
  }

  // ---- media sending (v1.2.0) ---------------------------------------------
  // Mirror of the phone's sendMedia: fresh key material, AES-GCM the
  // bytes, chunked upload of the ciphertext, then one envelope per
  // recipient device carrying the sealed material (media_key), plus
  // sync copies for my own other devices. Fail-closed: a peer with
  // no linked devices gets NO media — the web cannot seal the key
  // material to a legacy-only phone, and sending it readable would
  // hand the server the key.
  async function sendMediaDm(
    peer: string,
    chatId: string,
    bytes: Uint8Array,
    fileName: string,
    kind: string,
    durationSec = 0,
    waveform: number[] = [],
    existingId?: string,
  ): Promise<boolean> {
    const ws = wsRef.current;
    const client = e2eeRef.current;
    if (!session || !ws || ws.readyState !== WebSocket.OPEN || !client || deviceState.status !== "ready") {
      setSendError("Not connected — the file was not sent. Wait for the connection and try again.");
      return false;
    }
    const sizeLimit = kind === "image" ? 16 * 1024 * 1024 : 100 * 1024 * 1024;
    if (bytes.length >= sizeLimit) {
      setSendError(`This file is larger than ${sizeLimit / (1024 * 1024)} MB, so it was not sent.`);
      return false;
    }
    const id = existingId ?? newId();
    ownSentIdsRef.current.add(id);
    const material = generateMediaMaterial(fileName, durationSec, waveform);
    const localUrl = URL.createObjectURL(new Blob([bytes as BufferSource]));
    setLocalMediaUrls((prev) => ({ ...prev, [id]: localUrl }));
    pendingMediaRef.current.set(id, { peer, chatId, bytes, fileName, kind, durationSec, waveform });
    const media: MediaInfo = {
      mediaId: "",
      mediaKind: kind,
      material,
      fileName,
      durationSec: durationSec || undefined,
      waveform: waveform.length ? waveform : undefined,
      state: "uploading",
    };
    if (existingId) {
      updateMessageText(chatId, id, { media });
    } else {
      appendMessage({
        id,
        chatId,
        chatKind: "dm",
        from: session.username,
        text: mediaLabel(kind),
        kind,
        ts: Date.now(),
        mine: true,
        status: "sent",
        e2ee: true,
        media,
      });
      touchChat({ id: chatId, kind: "dm", title: peer, peerUsername: peer }, mediaLabel(kind));
    }
    const fail = (message: string) => {
      updateMessageText(chatId, id, { media: { ...media, state: "failed" } });
      setSendError(message);
      return false;
    };
    try {
      const devices = await client.peerDevices(peer);
      if (devices.length === 0) {
        return fail(
          `@${peer} has no linked device yet, so photos and files can't be sent end-to-end. Ask them to open the latest Tabut app once, then try again.`,
        );
      }
      const cipher = await encryptMediaBytes(bytes, material);
      const mediaId = await uploadMedia(session.token, kind, cipher);
      let sent = 0;
      for (const d of devices) {
        try {
          const wire = await client.encryptForWithRecovery(peer, d.device_id, material);
          const frameId = newId();
          idMapRef.current.set(frameId, id);
          ws.send(
            JSON.stringify({
              type: "send",
              to: peer,
              to_device: d.device_id,
              envelope: encodeEnvelope({
                from: session.username,
                kind,
                text: "",
                media_id: mediaId,
                media_kind: kind,
                media_key: wire,
                file_name: fileName,
                ...(durationSec > 0 ? { duration_sec: durationSec } : {}),
                ...(waveform.length
                  ? { waveform: waveform.map((v) => String(Math.round(Math.min(1, Math.max(0, v)) * 9))).join("") }
                  : {}),
                mid: id,
              }),
              id: frameId,
            }),
          );
          sent++;
        } catch {
          // That device misses this file; the next send retries its keys.
        }
      }
      if (sent === 0) {
        return fail(`Could not encrypt for @${peer} — nothing was sent. Try again in a moment.`);
      }
      // Sync copies to my own other devices (the phone files the
      // media as sent from the payload's media fields).
      try {
        const mine = await listDevices(session.token);
        const myId = client.getDeviceRecord()?.device_id;
        for (const d of mine) {
          if (!d.approved || d.device_id === myId) continue;
          try {
            const payload = E2eeClient.syncPayload(peer, kind, "", id, { mediaId, mediaKind: kind, material });
            const wire = await client.encryptFor(session.username, d.device_id, d.public_key, payload);
            const frameId = newId();
            idMapRef.current.set(frameId, id);
            ws.send(
              JSON.stringify({
                type: "send",
                to: session.username,
                to_device: d.device_id,
                envelope: encodeEnvelope({ from: session.username, kind: "message", text: wire, mid: id }),
                sync: true,
                id: frameId,
              }),
            );
          } catch {
            // One device missing a sync copy is not fatal.
          }
        }
      } catch {
        // Sync is best-effort.
      }
      pendingMediaRef.current.delete(id);
      updateMessageText(chatId, id, { media: { ...media, mediaId, state: undefined } });
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) handleExpired();
      return fail(e instanceof Error ? e.message : "Could not send the file.");
    }
  }

  function retryMedia(msg: ChatMessage) {
    const pending = pendingMediaRef.current.get(msg.id);
    if (!pending) {
      setSendError("This file is no longer available to retry — pick it again.");
      return;
    }
    if (pending.chatId.startsWith("group:")) {
      void sendMediaGroup(pending.chatId.replace("group:", ""), pending.chatId, pending.bytes, pending.fileName, pending.kind, pending.durationSec, pending.waveform, msg.id);
    } else {
      void sendMediaDm(pending.peer, pending.chatId, pending.bytes, pending.fileName, pending.kind, pending.durationSec, pending.waveform, msg.id);
    }
  }

  // Group media (v1.3.0): same encrypted upload as 1-1; the key
  // material travels inside the group envelope's per-member
  // entries (m), exactly like the phone's group media.
  async function sendMediaGroup(
    groupId: string,
    chatId: string,
    bytes: Uint8Array,
    fileName: string,
    kind: string,
    durationSec = 0,
    waveform: number[] = [],
    existingId?: string,
  ): Promise<boolean> {
    const client = e2eeRef.current;
    if (!session || !client || deviceState.status !== "ready") {
      setSendError("Encryption is not ready yet — the file was not sent. Wait a moment and try again.");
      return false;
    }
    const sizeLimit = kind === "image" ? 16 * 1024 * 1024 : 100 * 1024 * 1024;
    if (bytes.length >= sizeLimit) {
      setSendError(`This file is larger than ${sizeLimit / (1024 * 1024)} MB, so it was not sent.`);
      return false;
    }
    const id = existingId ?? newId();
    ownSentIdsRef.current.add(id);
    const material = generateMediaMaterial(fileName, durationSec, waveform);
    const localUrl = URL.createObjectURL(new Blob([bytes as BufferSource]));
    setLocalMediaUrls((prev) => ({ ...prev, [id]: localUrl }));
    pendingMediaRef.current.set(id, { peer: "", chatId, bytes, fileName, kind, durationSec, waveform });
    const media: MediaInfo = {
      mediaId: "",
      mediaKind: kind,
      material,
      fileName,
      durationSec: durationSec || undefined,
      waveform: waveform.length ? waveform : undefined,
      state: "uploading",
    };
    if (existingId) {
      updateMessageText(chatId, id, { media });
    } else {
      appendMessage({
        id,
        chatId,
        chatKind: "group",
        from: session.username,
        text: mediaLabel(kind),
        kind: "group",
        ts: Date.now(),
        mine: true,
        status: "sent",
        e2ee: true,
        media,
      });
    }
    const fail = (message: string) => {
      updateMessageText(chatId, id, { media: { ...media, state: "failed" } });
      setSendError(message);
      return false;
    };
    try {
      const members = groups.find((g) => g.group_id === groupId)?.members ?? [];
      const { cipher, blockedBy } = await client.encryptGroup(members, "", { mediaKey: material, self: true });
      if (!cipher) {
        return fail(
          blockedBy
            ? `Could not encrypt for @${blockedBy} — ask them to open Tabut once, then try again. Nothing was sent.`
            : "This file could not be encrypted for every group member, so it was not sent.",
        );
      }
      const cipherBytes = await encryptMediaBytes(bytes, material);
      const mediaId = await uploadMedia(session.token, kind, cipherBytes);
      await sendGroupMessage(
        session.token,
        groupId,
        cipher,
        {
          mediaKind: kind,
          mediaId,
          fileName,
          durationSec: durationSec || undefined,
          waveform: waveform.length
            ? waveform.map((v) => String(Math.round(Math.min(1, Math.max(0, v)) * 9))).join("")
            : undefined,
        },
        id,
      );
      pendingMediaRef.current.delete(id);
      updateMessageText(chatId, id, { media: { ...media, mediaId, state: undefined } });
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) handleExpired();
      return fail(e instanceof Error ? e.message : "Could not send the file.");
    }
  }

  function markMediaViewed(msg: ChatMessage) {
    if (!msg.media) return;
    updateMessageText(msg.chatId, msg.id, { media: { ...msg.media, viewed: true } });
  }

  // ---- forward + delete (v1.4.23) ----------------------------------------
  async function loadForwardBytes(msg: ChatMessage): Promise<Uint8Array | null> {
    if (!session || !msg.media) return null;
    try {
      const local = localMediaUrls[msg.id];
      if (local) return new Uint8Array(await (await fetch(local)).arrayBuffer());
      if (!msg.media.material || !msg.media.mediaId) return null;
      const cipher = await downloadMedia(session.token, msg.media.mediaId);
      return await decryptMediaBytes(cipher, msg.media.material);
    } catch {
      return null;
    }
  }

  async function forwardToChat(msg: ChatMessage, target: ChatMeta) {
    if (!session || !wsRef.current) return;
    setForwardMsg(null);
    setSendError("");
    if (screenProtectMap[msg.chatId]) {
      setSendError("Screen protect is on in that chat — forwarding is blocked.");
      return;
    }
    try {
      if (target.kind === "note") {
        appendMessage({
          ...msg,
          id: newId(),
          chatId: target.id,
          chatKind: "note",
          from: session.username,
          mine: true,
          ts: Date.now(),
          status: "sent",
          reactions: undefined,
          edited: undefined,
        });
        touchChat(target, msg.media ? mediaLabel(msg.media.mediaKind) : msg.text);
        return;
      }
      if (msg.media) {
        const bytes = await loadForwardBytes(msg);
        if (!bytes) {
          setSendError("Could not load that media to forward it.");
          return;
        }
        const fileName =
          msg.media.fileName ||
          (msg.media.mediaKind === "image"
            ? "photo.jpg"
            : msg.media.mediaKind === "video"
              ? "video.mp4"
              : msg.media.mediaKind === "voice"
                ? "voice.webm"
                : "document");
        if (target.kind === "group") {
          await sendMediaGroup(
            target.id.replace("group:", ""),
            target.id,
            bytes,
            fileName,
            msg.media.mediaKind,
            msg.media.durationSec ?? 0,
            msg.media.waveform ?? [],
          );
        } else {
          await sendMediaDm(
            target.peerUsername!,
            target.id,
            bytes,
            fileName,
            msg.media.mediaKind,
            msg.media.durationSec ?? 0,
            msg.media.waveform ?? [],
          );
        }
        return;
      }
      const kind = msg.kind === "sticker" || msg.kind === "contact" ? msg.kind : "message";
      if (target.kind === "group") {
        const client = e2eeRef.current;
        if (!client) return;
        const groupId = target.id.replace("group:", "");
        const members = groups.find((g) => g.group_id === groupId)?.members ?? [];
        const { cipher: wire, blockedBy } = await client.encryptGroup(members, msg.text, { self: true });
        if (!wire) {
          setSendError(
            blockedBy
              ? `Could not encrypt for @${blockedBy} — forwarding was not sent.`
              : "Could not encrypt for that group — forwarding was not sent.",
          );
          return;
        }
        const id = newId();
        ownSentIdsRef.current.add(id);
        appendMessage({
          id,
          chatId: target.id,
          chatKind: "group",
          from: session.username,
          text: kind === "sticker" ? "Sticker" : kind === "contact" ? "Contact" : msg.text,
          kind,
          ts: Date.now(),
          mine: true,
          status: "sent",
          e2ee: true,
        });
        touchChat(target, msg.text);
        await sendGroupMessage(session.token, groupId, wire, undefined, id);
        return;
      }
      const peer = target.peerUsername!;
      const id = newId();
      const isBuddyTarget =
        buddies.some((b) => b.username === peer) || requests.some((r) => r.username === peer);
      appendMessage({
        id,
        chatId: target.id,
        chatKind: "dm",
        from: session.username,
        text: kind === "sticker" ? "Sticker" : kind === "contact" ? "Contact" : msg.text,
        kind,
        ts: Date.now(),
        mine: true,
        status: "sent",
        e2ee: true,
      });
      touchChat(target, msg.text);
      await sendDm(peer, isBuddyTarget ? kind : "request", msg.text, id, wsRef.current);
    } catch (e) {
      setSendError(e instanceof Error ? e.message : "Forwarding failed.");
    }
  }

  async function sendDmDeleteControl(msg: ChatMessage): Promise<boolean> {
    const client = e2eeRef.current;
    const ws = wsRef.current;
    if (!client || !ws || ws.readyState !== WebSocket.OPEN) return false;
    const peer = msg.chatId.replace("dm:", "");
    const devices = await client.peerDevices(peer).catch(() => []);
    if (!devices.length) return false;
    const payload = JSON.stringify({ id: msg.id });
    const controlId = newId();
    let sent = 0;
    for (const d of devices) {
      try {
        const wire = await client.encryptForWithRecovery(peer, d.device_id, payload);
        ws.send(
          JSON.stringify({
            type: "send",
            to: peer,
            to_device: d.device_id,
            envelope: encodeEnvelope({ from: session!.username, kind: "delete", text: wire, mid: controlId }),
            id: newId(),
          }),
        );
        sent += 1;
      } catch {
        // Try the remaining devices.
      }
    }
    return sent > 0;
  }

  async function sendGroupDeleteControl(msg: ChatMessage): Promise<boolean> {
    const client = e2eeRef.current;
    if (!session || !client) return false;
    const groupId = msg.chatId.replace("group:", "");
    const members = groups.find((g) => g.group_id === groupId)?.members ?? [];
    const { cipher: wire } = await client.encryptGroup(
      members,
      JSON.stringify({ tabut_control: "delete", id: msg.id }),
      { self: true },
    );
    if (!wire) return false;
    await sendGroupMessage(session.token, groupId, wire, { mediaKind: "control", mediaId: "" }, newId());
    return true;
  }

  async function doDelete(msg: ChatMessage, forEveryone: boolean) {
    setDeleteMsg(null);
    if (!forEveryone) {
      removeMessage(msg.chatId, msg.id);
      return;
    }
    updateMessageText(msg.chatId, msg.id, {
      deleted: true,
      text: "You deleted this message",
      media: undefined,
      reactions: undefined,
      encrypted: false,
    });
    if (msg.chatKind === "note") return;
    const ok = msg.chatKind === "group" ? await sendGroupDeleteControl(msg) : await sendDmDeleteControl(msg);
    if (!ok) setSendError("Deleted here — could not reach their devices to delete it for everyone.");
  }

  async function onPickFiles(files: FileList | null) {
    if (!files || !session || !activeChat) return;
    setSendError("");
    if (activeChat.kind !== "dm" && activeChat.kind !== "group") {
      setSendError("Files can be sent in chats and groups.");
      return;
    }
    const peer = activeChat.peerUsername ?? "";
    for (const file of Array.from(files)) {
      const kind = file.type.startsWith("image/")
        ? "image"
        : file.type.startsWith("video/")
          ? "video"
          : file.type.startsWith("audio/")
            ? "voice"
            : "document";
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (activeChat.kind === "group") {
        await sendMediaGroup(activeChat.id.replace("group:", ""), activeChat.id, bytes, file.name || mediaLabel(kind), kind);
      } else {
        await sendMediaDm(peer, activeChat.id, bytes, file.name || mediaLabel(kind), kind);
      }
    }
  }

  // Voice recording: MediaRecorder, mp4 where the browser offers
  // it (plays everywhere), else WebM/Opus (Android plays it; the
  // phone records m4a/AAC — same envelope either way).
  async function startRecording() {
    if (!session || !activeChat || (activeChat.kind !== "dm" && activeChat.kind !== "group")) {
      setSendError("Voice messages can be sent in chats and groups.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"].find((m) =>
        MediaRecorder.isTypeSupported(m),
      );
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      recordChunksRef.current = [];
      recordCancelledRef.current = false;
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) recordChunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recordTimerRef.current) clearInterval(recordTimerRef.current);
        setRecording(false);
        if (recordCancelledRef.current) return;
        void finishRecording(recorder.mimeType);
      };
      recorderRef.current = recorder;
      recordStartRef.current = Date.now();
      setRecordSeconds(0);
      setRecording(true);
      recordTimerRef.current = setInterval(
        () => setRecordSeconds(Math.floor((Date.now() - recordStartRef.current) / 1000)),
        500,
      );
      recorder.start();
    } catch {
      setSendError("Microphone access was blocked — allow it in the browser to record a voice message.");
    }
  }

  async function finishRecording(mimeType: string) {
    if (!session || !activeChat || (activeChat.kind !== "dm" && activeChat.kind !== "group")) return;
    const blob = new Blob(recordChunksRef.current, { type: mimeType || "audio/webm" });
    if (blob.size === 0) return;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const durationSec = Math.max(1, Math.round((Date.now() - recordStartRef.current) / 1000));
    const ext = mimeType.includes("mp4") ? "m4a" : mimeType.includes("ogg") ? "ogg" : "webm";
    // Waveform peaks from the decoded audio, 40 bars like the phone.
    let waveform: number[] = [];
    try {
      const ctx = new AudioContext();
      const buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
      const data = buffer.getChannelData(0);
      const bars = 40;
      const step = Math.max(1, Math.floor(data.length / bars));
      for (let i = 0; i < bars; i++) {
        let peak = 0;
        for (let j = i * step; j < Math.min(data.length, (i + 1) * step); j += 16) {
          peak = Math.max(peak, Math.abs(data[j]));
        }
        waveform.push(Math.min(1, peak));
      }
      void ctx.close();
    } catch {
      waveform = [];
    }
    if (activeChat.kind === "group") {
      await sendMediaGroup(activeChat.id.replace("group:", ""), activeChat.id, bytes, `voice.${ext}`, "voice", durationSec, waveform);
    } else {
      await sendMediaDm(
        activeChat.peerUsername ?? "",
        activeChat.id,
        bytes,
        `voice.${ext}`,
        "voice",
        durationSec,
        waveform,
      );
    }
  }

  function stopRecording(cancel: boolean) {
    recordCancelledRef.current = cancel;
    recorderRef.current?.stop();
  }

  function handleExpired() {
    clearSession();
    router.replace("/");
  }

  function onComposerChange(v: string) {
    setComposer(v);
    if (!session || !activeChat || activeChat.kind !== "dm") return;
    const now = Date.now();
    if (now - lastTypingSentRef.current < 3000) return;
    lastTypingSentRef.current = now;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "typing", to: activeChat.peerUsername }));
    }
  }

  // ---- chat list ------------------------------------------------------------
  function openChat(chatId: string) {
    setActiveChatId(chatId);
    setTab("chats");
    setInfoOpen(false);
    setDmChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, unread: 0 } : c)));
    const list = loadMessages(chatId);
    setMessages((prev) => ({ ...prev, [chatId]: list }));
    const lastIncoming = [...list].reverse().find((m) => !m.mine);
    const ws = wsRef.current;
    if (lastIncoming && ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "read", id: lastIncoming.id, to: lastIncoming.from }));
    }
  }

  function openDm(username: string) {
    const id = `dm:${username}`;
    setDmChats((prev) => {
      if (prev.some((c) => c.id === id)) return prev;
      return [{ id, kind: "dm", title: username, peerUsername: username }, ...prev];
    });
    openChat(id);
  }

  function acceptRequest(username: string) {
    if (!session) return;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: "send",
          to: username,
          envelope: encodeEnvelope({ from: session.username, kind: "accept", text: "" }),
          id: newId(),
        }),
      );
    }
    setBuddies((prev) =>
      prev.some((b) => b.username === username)
        ? prev
        : [...prev, { username, addedAt: Date.now() }],
    );
    setRequests((prev) => prev.filter((r) => r.username !== username));
    openDm(username);
  }

  // Explicit Send friend request button (v1.4.34), like the
  // phone profile's Buddy request button: searching someone
  // and opening their chat showed only a note that the first
  // message becomes a request — no button to tap. This sends
  // the same kind:"request" envelope a first message would.
  async function sendFriendRequest() {
    if (!session || !activeChat || activeChat.kind !== "dm" || isBuddy || requestBusy) return;
    const peer = activeChat.peerUsername ?? "";
    if (!peer) return;
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setSendError("Not connected — the request was not sent. Wait for the connection and try again.");
      return;
    }
    setRequestBusy(true);
    setSendError("");
    const text = "Hi! I'd like to be your buddy on Tabut.";
    const id = newId();
    const outcome = await sendDm(peer, "request", text, id, ws);
    setRequestBusy(false);
    if (outcome === "failed") {
      setSendError(
        `Could not encrypt for @${peer} — their device keys are unavailable right now. Nothing was sent. Try again in a moment.`,
      );
      return;
    }
    appendMessage({
      id,
      chatId: activeChat.id,
      chatKind: "dm",
      from: session.username,
      text,
      kind: "request",
      ts: Date.now(),
      mine: true,
      status: "sent",
      e2ee: outcome === "e2ee",
    });
    touchChat(activeChat, text);
    setRequestSentTo((prev) => new Set(prev).add(peer));
  }

  function declineRequest(username: string) {
    // No 'decline' envelope exists on the phone — declining is local-only.
    setRequests((prev) => prev.filter((r) => r.username !== username));
  }

  function removeBuddy(username: string) {
    setBuddies((prev) => prev.filter((b) => b.username !== username));
    setInfoOpen(false);
  }

  function logout() {
    clearSession();
    router.replace("/");
  }

  // This browser's own device was unlinked in Settings → forget the
  // local record and set it up as a fresh device again.
  function handleUnlinkedMyDevice() {
    e2eeRef.current?.clearDeviceRecord();
    setDeviceState({ status: "none", deviceId: null });
    setLinkAttempt((n) => n + 1);
  }

  // ---- eye button (v1.0.1) ---------------------------------------------------
  // Same gesture as the phone home screen (HomeScreen.kt): 1-2 taps within
  // 900ms open Share (after a short wait), 3+ taps open Black Hole.
  function onEyeClick() {
    const now = Date.now();
    const taps = eyeTapsRef.current.filter((t) => now - t <= 900);
    taps.push(now);
    eyeTapsRef.current = taps;
    if (taps.length >= 3) {
      eyeTapsRef.current = [];
      if (eyeTimerRef.current) clearTimeout(eyeTimerRef.current);
      setUserMenuOpen(false);
      setBlackHoleOpen(true);
      return;
    }
    if (eyeTimerRef.current) clearTimeout(eyeTimerRef.current);
    eyeTimerRef.current = setTimeout(() => {
      eyeTapsRef.current = [];
      setUserMenuOpen(false);
      setShareOpen(true);
    }, 300);
  }

  // ---- derived lists ---------------------------------------------------------
  const nicknames = loadNicknames();
  const mutedMap = loadMuted();

  const noteLast = getChatMessages(NOTE_CHAT.id).slice(-1)[0];
  const noteMeta: ChatMeta = {
    ...NOTE_CHAT,
    lastMessage: noteLast ? noteLast.text : "Your private notes, in this browser only",
    lastTs: noteLast?.ts,
  };

  const groupMetas: ChatMeta[] = groups.map((g) => ({
    id: `group:${g.group_id}`,
    kind: "group",
    title: g.name,
    memberCount: g.members.length,
  }));

  const allChats: ChatMeta[] = [...groupMetas, ...dmChats].sort(
    (a, b) => (b.lastTs ?? 0) - (a.lastTs ?? 0),
  );

  const visibleChats = allChats.filter((c) => {
    if (filter === "unread" && !(c.unread ?? 0)) return false;
    if (filter === "people" && c.kind !== "dm") return false;
    if (filter === "group" && c.kind !== "group") return false;
    if (search) {
      const q = search.toLowerCase();
      const title = (nicknames[c.peerUsername ?? ""] ?? c.title).toLowerCase();
      if (!title.includes(q) && !(c.peerUsername ?? "").toLowerCase().includes(q)) return false;
    }
    return true;
  });

  // Active = buddies online right now (v1.4.40, same as the
  // phone): "active" means active — a buddy who is not online
  // does not belong here. Requests I sent that are still
  // waiting live under Request with a Waiting label.
  const activeBuddies = buddies.filter((b) => presenceMap[b.username] === true);
  const waitingRequests: { username: string }[] = dmChats
    .filter(
      (c) =>
        c.kind === "dm" &&
        c.peerUsername &&
        c.peerUsername !== session?.username &&
        !buddies.some((b) => b.username === c.peerUsername) &&
        getChatMessages(c.id).some((m) => m.mine && m.kind === "request"),
    )
    .map((c) => ({ username: c.peerUsername! }));
  const buddyQuery = buddySearch.trim().toLowerCase();
  const visibleRequests = buddyQuery
    ? requests.filter((r) => r.username.toLowerCase().includes(buddyQuery))
    : requests;
  const visibleActiveBuddies = buddyQuery
    ? activeBuddies.filter(
        (b) =>
          b.username.toLowerCase().includes(buddyQuery) ||
          (b.displayName ?? "").toLowerCase().includes(buddyQuery),
      )
    : activeBuddies;
  const visibleBuddies = buddyQuery
    ? buddies.filter(
        (b) =>
          b.username.toLowerCase().includes(buddyQuery) ||
          (b.displayName ?? "").toLowerCase().includes(buddyQuery),
      )
    : buddies;
  // Mobile detail = an open chat only (the chat takes the whole
  // screen, with a back button to the list).
  const mobileDetailOpen = tab === "chats" && activeChatId !== null;

  if (!booted || !session) {
    return (
      <div className="flex h-dvh items-center justify-center bg-bg text-ink">
        <Spinner label="Opening Tabut Web…" />
      </div>
    );
  }

  // ---- device setup (v1.4.31) ---------------------------------------------
  // No QR gate after a password login: this is only the brief
  // setup moment (register + self-approve + prekeys), or a
  // server-reachability error with a retry. It heals itself —
  // the setup effect retries every 3s while in error.
  if (deviceState.status !== "ready") {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-bg px-[6%] py-8 text-ink">
        <div className="w-full max-w-[440px] rounded-[28px] border border-line bg-panel px-6 py-8 text-center shadow-xl sm:px-8">
          <h1 className="text-headline font-bold">Tabut Web</h1>
          {deviceState.status === "error" ? (
            <>
              <p className="mt-2 mb-4 text-body leading-relaxed text-danger">
                {deviceState.error ?? "Could not reach the Tabut server."}
              </p>
              <PrimaryButton onClick={() => setLinkAttempt((n) => n + 1)} className="w-full">
                Try again
              </PrimaryButton>
            </>
          ) : (
            <p className="mt-3 flex items-center justify-center gap-2 text-body text-muted">
              <Spinner label="" />
              {deviceState.status === "gone"
                ? "This browser was unlinked — setting it up again…"
                : "Opening your chats…"}
            </p>
          )}
          <button
            type="button"
            onClick={logout}
            className="mt-6 text-caption font-bold text-muted hover:text-ink"
          >
            Log out
          </button>
        </div>
      </div>
    );
  }

  const chatTitle = (c: ChatMeta) =>
    c.kind === "dm" ? nicknames[c.peerUsername ?? ""] ?? c.title : c.title;

  // Desktop (v1.4.8): no tab bar, no profile header — the chats
  // header (logo, connection, eye, avatar→settings, +) is the
  // only header. Mobile keeps the per-tab profile header.
  const chatsHeader = (
    <>
      <span className="flex-1 text-display font-bold">Tabut</span>
      <span
        role="status"
        aria-label={
          wsState === "online" ? "Connected" : wsState === "connecting" ? "Connecting" : "Offline"
        }
        title={
          wsState === "online" ? "Connected" : wsState === "connecting" ? "Connecting…" : "Offline"
        }
        className={`h-3 w-3 shrink-0 rounded-full ${
          wsState === "online"
            ? "bg-success"
            : wsState === "connecting"
              ? "bg-warn"
              : "bg-danger"
        }`}
      />
      {/* One user icon (v1.4.22): share, new chat/group, theme
          and log out live in its menu. */}
      <span className="relative">
        <button
          type="button"
          aria-label="Your menu"
          aria-haspopup="menu"
          aria-expanded={userMenuOpen}
          onClick={() => setUserMenuOpen((v) => !v)}
          className="relative flex rounded-full outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <Avatar username={session.username} displayName={profile?.display_name} size={40} />
          {shareHost.status.phase === "live" && (
            <span
              className="absolute top-0 right-0 h-2.5 w-2.5 rounded-full bg-danger"
              aria-label="A share is live"
              title="A share is live"
            />
          )}
        </button>
        {userMenuOpen && (
          <>
            <span className="fixed inset-0 z-30" onClick={() => setUserMenuOpen(false)} />
            <span
              role="menu"
              className="absolute top-full right-0 z-40 mt-2 block w-64 overflow-hidden rounded-[16px] border border-line bg-card shadow-xl"
            >
              <span className="flex items-center gap-3 px-4 py-3">
                <Avatar username={session.username} displayName={profile?.display_name} size={40} />
                <span className="min-w-0">
                  <span className="block truncate text-row font-bold">
                    {profile?.display_name ?? session.username}
                  </span>
                  <span className="block truncate text-caption text-muted">@{session.username}</span>
                </span>
              </span>
              <span className="block border-t border-line" />
              <button
                type="button"
                role="menuitem"
                onClick={onEyeClick}
                className="flex w-full items-center gap-3 px-4 py-3 text-left text-body hover:bg-hover"
              >
                <Eye size={20} className="shrink-0 text-muted" />
                <span className="flex-1">Screen share</span>
                {shareHost.status.phase === "live" && <span className="h-2.5 w-2.5 rounded-full bg-danger" title="A share is live" />}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setUserMenuOpen(false);
                  setNewChatOpen(true);
                }}
                className="flex w-full items-center gap-3 px-4 py-3 text-left text-body hover:bg-hover"
              >
                <MessageCircle size={20} className="shrink-0 text-muted" />
                New chat
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setUserMenuOpen(false);
                  setNewGroupOpen(true);
                }}
                className="flex w-full items-center gap-3 px-4 py-3 text-left text-body hover:bg-hover"
              >
                <Users size={20} className="shrink-0 text-muted" />
                New group
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setUserMenuOpen(false);
                  setDevicesOpen(true);
                }}
                className="flex w-full items-center gap-3 px-4 py-3 text-left text-body hover:bg-hover"
              >
                <MonitorSmartphone size={20} className="shrink-0 text-muted" />
                Linked devices
              </button>
              <InstallAppMenuItem onDone={() => setUserMenuOpen(false)} />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setUserMenuOpen(false);
                  setTheme(theme === "dark" ? "light" : "dark");
                }}
                className="flex w-full items-center gap-3 px-4 py-3 text-left text-body hover:bg-hover"
              >
                {theme === "dark" ? (
                  <Sun size={20} className="shrink-0 text-muted" />
                ) : (
                  <Moon size={20} className="shrink-0 text-muted" />
                )}
                {theme === "dark" ? "Light mode" : "Dark mode"}
              </button>
              <span className="block border-t border-line" />
              <button
                type="button"
                role="menuitem"
                onClick={logout}
                className="flex w-full items-center gap-3 px-4 py-3 text-left text-body text-danger hover:bg-hover"
              >
                <LogOut size={20} className="shrink-0" />
                Log out
              </button>
            </span>
          </>
        )}
      </span>
    </>
  );

  const profileHeader = (
    <>
      <Avatar username={session.username} displayName={profile?.display_name} size={44} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-row font-bold">
          {profile?.display_name ?? session.username}
        </span>
        <span className="block truncate text-caption text-muted">@{session.username}</span>
      </span>
      <IconButton label="New chat or group" onClick={() => setPlusOpen(true)}>
        <Plus size={24} />
      </IconButton>
    </>
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-bg text-ink md:flex-row">
      {/* ============ Sidebar ============ */}
      <aside
        className={`h-full w-full flex-col overflow-hidden border-r border-line bg-panel ${
          mobileDetailOpen ? "hidden md:flex" : "flex"
        } md:w-[30%] md:min-w-[320px] md:max-w-[400px]`}
      >
        <header className="flex h-[72px] shrink-0 items-center gap-3 bg-bar px-[5%]">
          <div className="hidden md:contents">{chatsHeader}</div>
          <div className="contents md:hidden">{tab === "chats" ? chatsHeader : profileHeader}</div>
        </header>

        {recoveryWarning && (
          <div className="mx-[5%] mt-2 flex items-start gap-2 rounded-[12px] bg-warnbg p-3 text-[13px] leading-relaxed text-warntext">
            <ShieldAlert size={16} className="mt-0.5 shrink-0" />
            <span className="flex-1">{recoveryWarning}</span>
            <button type="button" aria-label="Dismiss" onClick={() => setRecoveryWarning("")}>
              <X size={16} />
            </button>
          </div>
        )}

        {/* Recovery words (v1.4.47): QR / saved-session sign-ins
            with none set are asked here, once per session. */}
        <RecoveryWordsHomeGate session={session} />

        {tab === "chats" && filter !== "buddies" && (
          <div className="px-[5%] pt-3">
            <SearchInput value={search} onChange={setSearch} placeholder="Search chats and usernames" />
          </div>
        )}
        {tab === "chats" && (
          <>
            {/* Mobile filters (v1.4.16): no bottom tab bar on mobile
                either — Buddies lives here as a filter, like desktop. */}
            <div className="no-scrollbar flex gap-2 overflow-x-auto px-[5%] pt-3 md:hidden">
              {(["all", "unread", "people", "group"] as Filter[]).map((f) => (
                <FilterChip key={f} active={filter === f} onClick={() => setFilter(f)}>
                  {f === "all" ? "All" : f === "unread" ? "Unread" : f === "people" ? "People" : "Group"}
                </FilterChip>
              ))}
              <FilterChip active={filter === "buddies"} onClick={() => setFilter("buddies")}>
                {`Buddies${requests.length ? ` (${requests.length})` : ""}`}
              </FilterChip>
            </div>
            {/* Desktop filters (v1.4.8): All | Buddies — the buddies
                list lives here as a filter, no tab bar on desktop. */}
            <div className="hidden gap-2 px-[5%] pt-3 md:flex">
              <FilterChip active={filter === "all"} onClick={() => setFilter("all")}>
                All
              </FilterChip>
              <FilterChip active={filter === "buddies"} onClick={() => setFilter("buddies")}>
                {`Buddies${requests.length ? ` (${requests.length})` : ""}`}
              </FilterChip>
            </div>
          </>
        )}

        {(tab === "buddies" || (tab === "chats" && filter === "buddies")) && (
          <div className="px-[5%] pt-3">
            <SearchInput value={buddySearch} onChange={setBuddySearch} placeholder="Search buddies" />
          </div>
        )}
        {(tab === "buddies" || (tab === "chats" && filter === "buddies")) && (
          <div className="no-scrollbar flex gap-2 overflow-x-auto px-[5%] pt-3">
            {(["request", "active", "buddies"] as BuddySub[]).map((s) => (
              <FilterChip key={s} active={buddySub === s} onClick={() => setBuddySub(s)}>
                {s === "request"
                  ? `Request${requests.length ? ` (${requests.length})` : ""}`
                  : s === "active"
                    ? "Active"
                    : "Buddies"}
              </FilterChip>
            ))}
          </div>
        )}

        {/* Sidebar content per tab */}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {tab === "chats" && filter !== "buddies" && (
            <>
              {/* Pinned hides while searching (v1.4.19) — search results
                  are only the matching chats. */}
              {!search.trim() && (
                <>
                  <SectionTitle>Pinned</SectionTitle>
                  <ChatRow
                    title="Note to self"
                    preview={noteMeta.lastMessage}
                    time={noteMeta.lastTs ? formatChatTime(noteMeta.lastTs) : undefined}
                    username={session.username}
                    displayName="Note to self"
                    active={activeChatId === NOTE_CHAT.id}
                    onClick={() => openChat(NOTE_CHAT.id)}
                  />
                </>
              )}
              <SectionTitle>Chats</SectionTitle>
              {visibleChats.length === 0 ? (
                <EmptyState
                  icon={<MessageCircle size={28} />}
                  title="No chats yet"
                />
              ) : (
                visibleChats.map((c) => (
                  <ChatRow
                    key={c.id}
                    title={chatTitle(c)}
                    preview={
                      c.kind === "group"
                        ? c.lastMessage
                        : c.lastMessage ?? ""
                    }
                    time={c.lastTs ? formatChatTime(c.lastTs) : undefined}
                    username={c.kind === "group" ? c.id : c.peerUsername ?? ""}
                    displayName={chatTitle(c)}
                    unread={mutedMap[c.id] ? 0 : c.unread ?? 0}
                    active={activeChatId === c.id}
                    online={c.kind === "dm" && c.peerUsername ? presenceMap[c.peerUsername] ?? null : null}
                    onClick={() => openChat(c.id)}
                  />
                ))
              )}
            </>
          )}

          {(tab === "buddies" || (tab === "chats" && filter === "buddies")) && (
            <>
              {buddySub === "request" && (
                <>
                  {visibleRequests.length === 0 && waitingRequests.length === 0 ? (
                    <EmptyState
                      icon={<Users size={28} />}
                      title={buddyQuery ? "No matches" : "No requests"}
                      text={buddyQuery ? undefined : "Friend requests people send you appear here."}
                    />
                  ) : (
                    <>
                    {waitingRequests.map((w) => (
                      <ChatRow
                        key={`waiting-${w.username}`}
                        title={w.username}
                        preview="Request sent — waiting"
                        username={w.username}
                        onClick={() => openDm(w.username)}
                      />
                    ))}
                    {visibleRequests.map((r) => (
                      <div key={r.username} className="px-[5%] py-2">
                        <div className="flex items-center gap-3 rounded-[16px] bg-card p-3">
                          <Avatar username={r.username} size={48} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-row font-semibold">@{r.username}</span>
                            <span className="block truncate text-caption text-muted">
                              {r.text || "Friend request"}
                            </span>
                          </span>
                          <span className="flex shrink-0 flex-col gap-1.5">
                            <button
                              type="button"
                              onClick={() => acceptRequest(r.username)}
                              className="flex items-center gap-1 rounded-full bg-brand px-3 py-1.5 text-micro font-bold text-white"
                            >
                              <Check size={13} /> Accept
                            </button>
                            <button
                              type="button"
                              onClick={() => declineRequest(r.username)}
                              className="rounded-full bg-surface px-3 py-1.5 text-micro font-bold text-muted"
                            >
                              Decline
                            </button>
                          </span>
                        </div>
                      </div>
                    ))}
                    </>
                  )}
                </>
              )}
              {buddySub === "active" && (
                <>
                  {visibleActiveBuddies.length === 0 ? (
                    <EmptyState
                      icon={<Users size={28} />}
                      title={buddyQuery ? "No matches" : "No one active"}
                      text={buddyQuery ? undefined : "Buddies who are online right now appear here."}
                    />
                  ) : (
                    visibleActiveBuddies.map((b) => (
                      <ChatRow
                        key={b.username}
                        title={b.displayName ?? b.username}
                        preview="Active now"
                        username={b.username}
                        displayName={b.displayName}
                        online
                        onClick={() => openDm(b.username)}
                      />
                    ))
                  )}
                </>
              )}
              {buddySub === "buddies" && (
                <>
                  {visibleBuddies.length === 0 ? (
                    <EmptyState
                      icon={<Users size={28} />}
                      title={buddyQuery ? "No matches" : "No buddies yet"}
                      text={
                        buddyQuery
                          ? undefined
                          : "Accept a friend request, or start a chat — your first message becomes a friend request, and they become your buddy when they accept."
                      }
                    />
                  ) : (
                    visibleBuddies.map((b) => (
                      <ChatRow
                        key={b.username}
                        title={b.displayName ?? b.username}
                        preview={`@${b.username}`}
                        username={b.username}
                        displayName={b.displayName}
                        online={presenceMap[b.username] ?? null}
                        onClick={() => openDm(b.username)}
                      />
                    ))
                  )}
                </>
              )}

            </>
          )}

          {tab === "story" && (
            <StoriesPanel
              session={session}
              e2ee={deviceState.status === "ready" ? e2eeRef.current : null}
              buddies={buddies.map((b) => b.username)}
            />
          )}

          {tab === "share" && (
            <SharePanel
              status={shareHost.status}
              localStream={shareHost.localStream}
              viewerFrame={shareHost.viewerFrame}
              onStart={() => void shareHost.start()}
              onStop={() => void shareHost.stop()}
              onToggleMic={shareHost.toggleMic}
              onToggleSpeaker={shareHost.toggleSpeaker}
            />
          )}

          {/* Settings is mobile-only (v1.4.10): desktop has no
              settings screen — just the sun/moon theme toggle
              in the header. */}
          {tab === "settings" && (
            <div className="px-[5%] pt-2 md:hidden">
              <SettingsView
                session={session}
                profile={profile}
                theme={theme}
                onThemeChange={setTheme}
                onLogout={logout}
                onProfileUpdated={(s, p) => {
                  setSession(s);
                  setProfile(p);
                  saveSession(s);
                }}
                myDeviceId={deviceState.deviceId}
                onUnlinkedMyDevice={handleUnlinkedMyDevice}
              />
            </div>
          )}
        </div>

        {/* Desktop has no tab bar (v1.4.8): Buddies is a filter,
            Story/Share/Settings tabs are mobile-only. */}
      </aside>

      {/* ============ Main pane ============ */}
      <main
        className={`relative min-h-0 min-w-0 flex-1 flex-col bg-chatbg ${
          mobileDetailOpen ? "flex" : "hidden md:flex"
        }`}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            setDraggingFiles(true);
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDraggingFiles(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDraggingFiles(false);
          if (e.dataTransfer.files.length) void onPickFiles(e.dataTransfer.files);
        }}
        onPaste={(e) => {
          // Copied images/files paste straight into the chat
          // (v1.4.21) — same send path as attach and drag &
          // drop. Plain text pastes normally (no files, no
          // preventDefault).
          if (e.clipboardData.files.length) {
            e.preventDefault();
            void onPickFiles(e.clipboardData.files);
          }
        }}
      >
        {draggingFiles && activeChat && (
          <div className="pointer-events-none absolute inset-3 z-30 flex items-center justify-center rounded-[20px] border-2 border-dashed border-brand bg-panel/85">
            <p className="text-headline font-bold text-brand">Drop files to send</p>
          </div>
        )}
        {tab === "story" ? (
          <div className="hidden h-full flex-1 items-center justify-center md:flex">
            <EmptyState
              icon={<Camera size={28} />}
              title="Stories"
              text="Pick a story on the left to view it, or post one with Add to story."
            />
          </div>
        ) : tab === "share" ? (
          <div className="hidden h-full flex-1 items-center justify-center md:flex">
            <EmptyState
              icon={<MonitorUp size={28} />}
              title="Screen share"
              text={
                shareHost.status.phase === "live"
                  ? `You are sharing your screen — ${shareHost.status.viewers} watching. The link and controls are on the left.`
                  : "Start a screen share on the left and send the link to whoever should watch."
              }
            />
          </div>
        ) : !activeChat ? (
          <div className="flex h-full flex-1 flex-col items-center justify-center gap-3 bg-panel px-[8%] text-center">
            <MessageCircle size={56} className="text-muted" />
            <h2 className="text-title font-bold">Tabut Web</h2>
          </div>
        ) : (
          <>
            <header className="flex h-[72px] shrink-0 items-center gap-3 border-b border-line bg-bar px-3 md:px-4">
              <button
                type="button"
                aria-label="Back to chats"
                onClick={() => setActiveChatId(null)}
                className="rounded-full p-2 text-muted hover:bg-hover md:hidden"
              >
                <ArrowLeft size={22} />
              </button>
              <Avatar
                username={activeChat.kind === "group" ? activeChat.id : activePeer}
                displayName={chatTitle(activeChat)}
                size={44}
                online={activeChat.kind === "dm" ? presence?.online ?? null : null}
              />
              <button
                type="button"
                className="min-w-0 flex-1 text-left"
                onClick={() => setInfoOpen((v) => !v)}
              >
                <span className="block truncate text-row font-bold">{chatTitle(activeChat)}</span>
                <span
                  className={`block truncate text-[13px] ${
                    typingFrom === activePeer ? "text-online" : "text-muted"
                  }`}
                >
                  {typingFrom === activePeer
                    ? "typing…"
                    : activeChat.kind === "group"
                      ? `${activeChat.memberCount ?? 0} members`
                      : activeChat.kind === "note"
                        ? "Only you can see this"
                        : presence
                          ? presence.online
                            ? "Online"
                            : formatLastSeen(presence.last_seen_at)
                          : ""}
                </span>
              </button>
              {/* No call buttons on web (v1.4.12) — calls are phone-only. */}
              <IconButton label="Chat info" onClick={() => setInfoOpen((v) => !v)}>
                <Info size={22} />
              </IconButton>
            </header>

            {activeChat.kind === "dm" && peerE2ee[activePeer] === true && (
              <div className="flex shrink-0 items-start gap-2 bg-card px-4 py-2 text-[13px] leading-relaxed text-muted">
                <Lock size={16} className="mt-0.5 shrink-0 text-success" />
                <span>
                  End-to-end encrypted — only you and @{activePeer} can read these messages. This
                  browser is your second device.
                </span>
              </div>
            )}

            {activeChat.kind === "dm" && peerE2ee[activePeer] === false && (
              <div className="flex shrink-0 items-start gap-2 bg-warnbg px-4 py-2 text-[13px] leading-relaxed text-warntext">
                <ShieldAlert size={16} className="mt-0.5 shrink-0" />
                <span>
                  @{activePeer} has not linked an encrypted device yet, so messages sent from
                  web are not end-to-end encrypted. Phone-to-phone chats in the Tabut app are
                  encrypted.
                </span>
              </div>
            )}

            {incomingRequest && !isBuddy && (
              <div className="flex shrink-0 flex-wrap items-center gap-2 bg-brandcontainer px-4 py-2.5">
                <span className="flex-1 text-[13.5px] leading-relaxed text-ink">
                  @{activePeer} sent you a friend request.
                </span>
                <button
                  type="button"
                  onClick={() => acceptRequest(activePeer)}
                  className="flex items-center gap-1 rounded-full bg-brand px-3.5 py-1.5 text-micro font-bold text-white"
                >
                  <Check size={13} /> Accept
                </button>
                <button
                  type="button"
                  onClick={() => declineRequest(activePeer)}
                  className="rounded-full bg-surface px-3.5 py-1.5 text-micro font-bold text-muted"
                >
                  Decline
                </button>
              </div>
            )}

            <div className="min-h-0 flex-1 overflow-y-auto px-[7%] py-5">
              {activeChat.kind === "dm" && !isBuddy && !incomingRequest && (
                <div className="mx-auto mb-3 flex max-w-[420px] flex-col items-center gap-2.5 rounded-[20px] bg-card px-4 py-3.5 text-center">
                  <p className="text-[13px] leading-relaxed text-muted">
                    {requestSent
                      ? `Request sent — waiting for @${activePeer} to accept.`
                      : `You are not buddies with @${activePeer} yet.`}
                  </p>
                  {!requestSent && (
                    <button
                      type="button"
                      disabled={requestBusy}
                      onClick={() => void sendFriendRequest()}
                      className="flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-caption font-bold text-white disabled:opacity-60"
                    >
                      <UserPlus size={15} />
                      {requestBusy ? "Sending…" : "Send friend request"}
                    </button>
                  )}
                </div>
              )}
              <AnimatePresence initial={false}>
                {activeMessages.map((m) => (
                  <MessageBubble
                    key={m.id}
                    msg={m}
                    showSender={activeChat.kind === "group"}
                    token={session?.token ?? ""}
                    localUrl={localMediaUrls[m.id]}
                    onViewed={markMediaViewed}
                    onRetry={retryMedia}
                    onForward={(msg) => {
                      setForwardMsg(msg);
                      setForwardSearch("");
                    }}
                    onDelete={setDeleteMsg}
                    screenProtect={Boolean(screenProtectMap[activeChat.id])}
                  />
                ))}
              </AnimatePresence>
              <div ref={messagesEndRef} />
            </div>

            {sendError && (
              <div className="shrink-0 bg-dangerbg px-4 py-2 text-[13px] text-danger">{sendError}</div>
            )}

            <div className="shrink-0 bg-bar px-4 pt-1">
              {recording ? (
                <div className="flex items-center gap-3 pb-3">
                  <span className="h-3 w-3 shrink-0 animate-pulse rounded-full bg-danger" />
                  <span className="text-body font-semibold">
                    {Math.floor(recordSeconds / 60)}:{String(recordSeconds % 60).padStart(2, "0")}
                  </span>
                  <span className="flex-1 text-[13px] text-muted">Recording voice message…</span>
                  <button
                    type="button"
                    aria-label="Cancel recording"
                    onClick={() => stopRecording(true)}
                    className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full bg-surface text-danger"
                  >
                    <Trash2 size={20} />
                  </button>
                  <button
                    type="button"
                    aria-label="Send voice message"
                    onClick={() => stopRecording(false)}
                    className="flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-full bg-brand text-white"
                  >
                    <Send size={22} />
                  </button>
                </div>
              ) : (
              <div className="flex items-end gap-2.5 pb-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    void onPickFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  aria-label="Attach a photo, video or file"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex h-[54px] w-[44px] shrink-0 items-center justify-center rounded-full text-muted hover:text-ink"
                >
                  <Paperclip size={22} />
                </button>
                <textarea
                  ref={composerRef}
                  value={composer}
                  onChange={(e) => onComposerChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      sendCurrent();
                    }
                  }}
                  rows={1}
                  placeholder={
                    activeChat.kind === "note"
                      ? "Write a note to yourself…"
                      : `Message ${activeChat.kind === "group" ? activeChat.title : "@" + activePeer}`
                  }
                  className="max-h-[120px] flex-1 resize-none rounded-full bg-surface px-[18px] py-3 text-body leading-relaxed outline-none"
                />
                {composer.trim() ? (
                  <button
                    type="button"
                    aria-label="Send"
                    onClick={sendCurrent}
                    className="flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-full bg-brand text-white"
                  >
                    <Send size={22} />
                  </button>
                ) : (
                  <button
                    type="button"
                    aria-label="Record a voice message"
                    onClick={() => void startRecording()}
                    className="flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-full bg-brand text-white"
                  >
                    <Mic size={22} />
                  </button>
                )}
              </div>
              )}
              <div className="h-5 text-[13px] text-online">
                {typingFrom === activePeer ? "typing…" : ""}
              </div>
            </div>
          </>
        )}
      </main>

      {/* ============ Info panel (desktop) ============ */}
      {infoOpen && activeChat && activeChat.kind !== "note" && (
        <div className="hidden h-full lg:block lg:w-[340px] lg:min-w-[300px]">
          <InfoPanel
            chat={activeChat}
            session={session}
            isBuddy={isBuddy}
            onClose={() => setInfoOpen(false)}
            onFocusComposer={() => composerRef.current?.focus()}
            onClearChat={() => setClearConfirm(true)}
            onRemoveBuddy={removeBuddy}
            requestSent={requestSent}
            requestBusy={requestBusy}
            onSendRequest={() => void sendFriendRequest()}
            onGroupLeft={(gid) => {
              setGroups((prev) => prev.filter((g) => g.group_id !== gid));
              setActiveChatId(null);
              setInfoOpen(false);
            }}
            onGroupRenamed={(gid, name) => {
              setGroups((prev) => prev.map((g) => (g.group_id === gid ? { ...g, name } : g)));
            }}
          />
        </div>
      )}

      {/* No bottom tab bar on mobile either (v1.4.16) — Buddies is a
          filter pill, theme is the header sun/moon, share opens from
          the eye button. */}

      <PlusMenu
        open={plusOpen}
        onClose={() => setPlusOpen(false)}
        onNewChat={() => setNewChatOpen(true)}
        onNewGroup={() => setNewGroupOpen(true)}
      />
      <ShareSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        session={session}
        shareStatus={shareHost.status}
        localStream={shareHost.localStream}
        viewerFrame={shareHost.viewerFrame}
        onStartShare={() => void shareHost.start()}
        onStopShare={() => void shareHost.stop()}
        onToggleMic={shareHost.toggleMic}
        onToggleSpeaker={shareHost.toggleSpeaker}
      />
      <BlackHoleSheet
        open={blackHoleOpen}
        onClose={() => setBlackHoleOpen(false)}
        onOpenNote={() => openChat(NOTE_CHAT.id)}
      />
      <NewChatSheet
        open={newChatOpen}
        onClose={() => setNewChatOpen(false)}
        session={session}
        onOpenChat={openDm}
      />
      <DevicesSheet
        open={devicesOpen}
        onClose={() => setDevicesOpen(false)}
        session={session}
        myDeviceId={deviceState.deviceId}
        onUnlinkedMyDevice={handleUnlinkedMyDevice}
      />
      <NewGroupSheet
        open={newGroupOpen}
        onClose={() => setNewGroupOpen(false)}
        session={session}
        onCreated={(gid) => {
          listMyGroups(session.token).then(setGroups).catch(() => undefined);
          openChat(`group:${gid}`);
        }}
      />
      <Modal open={clearConfirm} onClose={() => setClearConfirm(false)} title="Clear this chat?">
        <p className="text-body leading-relaxed text-muted">
          This deletes the messages saved in this browser only. The server and your phone keep
          their own copies.
        </p>
        <div className="mt-5 flex gap-2.5">
          <GhostButton onClick={() => setClearConfirm(false)} className="flex-1">
            Cancel
          </GhostButton>
          <PrimaryButton
            className="flex-1 bg-danger!"
            onClick={() => {
              if (activeChatId) {
                saveMessages(activeChatId, []);
                setMessages((prev) => ({ ...prev, [activeChatId]: [] }));
              }
              setClearConfirm(false);
            }}
          >
            Clear
          </PrimaryButton>
        </div>
      </Modal>

      <Modal open={forwardMsg !== null} onClose={() => setForwardMsg(null)} title="Forward to">
        <SearchInput value={forwardSearch} onChange={setForwardSearch} placeholder="Search chats" />
        <div className="mt-3 max-h-[320px] overflow-y-auto">
          {([NOTE_CHAT, ...dmChats, ...groups.map((g) => ({ id: `group:${g.group_id}`, kind: "group" as const, title: g.name }))] as ChatMeta[])
            .filter((c) => {
              const q = forwardSearch.trim().toLowerCase();
              if (!q) return true;
              return c.title.toLowerCase().includes(q) || (c.peerUsername ?? "").toLowerCase().includes(q);
            })
            .map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => forwardMsg && void forwardToChat(forwardMsg, c)}
                className="flex w-full items-center gap-3 rounded-[12px] px-2 py-2.5 text-left hover:bg-hover"
              >
                <Avatar username={c.peerUsername ?? c.title} displayName={c.title} size={40} />
                <span className="min-w-0 flex-1 truncate text-row font-semibold">{c.title}</span>
                {c.kind === "group" && <span className="text-caption text-muted">Group</span>}
              </button>
            ))}
        </div>
      </Modal>

      <Modal open={deleteMsg !== null} onClose={() => setDeleteMsg(null)} title="Delete message?">
        <div className="flex flex-col gap-2.5">
          {deleteMsg?.mine && deleteMsg.chatKind !== "note" && (
            <PrimaryButton
              className="bg-danger!"
              onClick={() => deleteMsg && void doDelete(deleteMsg, true)}
            >
              Delete for everyone
            </PrimaryButton>
          )}
          <GhostButton onClick={() => deleteMsg && void doDelete(deleteMsg, false)}>
            Delete for me
          </GhostButton>
          <GhostButton onClick={() => setDeleteMsg(null)}>Cancel</GhostButton>
        </div>
      </Modal>
    </div>
  );
}
