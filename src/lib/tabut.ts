// ---------------------------------------------------------------------------
// Tabut web client — typed API + WebSocket helpers for the Tabut server.
// Server: Axum/Rust. Its address comes ONLY from the
// NEXT_PUBLIC_TABUT_API_URL env variable (v1.4.29) — never
// hardcoded here, so the code carries no raw API address.
// Set it in Vercel (Project → Settings → Environment
// Variables) or in .env.local for local dev; see README.md.
// Only endpoints the server or the current app actually use are called here.
// ---------------------------------------------------------------------------

export const API_URL: string = (
  process.env.NEXT_PUBLIC_TABUT_API_URL ?? ""
).replace(/\/+$/, "");

if (!API_URL && typeof window !== "undefined") {
  console.error(
    "NEXT_PUBLIC_TABUT_API_URL is not set — Tabut Web cannot reach its server. " +
      "Set it in Vercel (Settings → Environment Variables) or .env.local, then redeploy.",
  );
}

export function wsUrl(token: string, deviceId?: string): string {
  const base = API_URL.replace(/^http:/, "ws:").replace(/^https:/, "wss:");
  const q = `token=${encodeURIComponent(token)}${deviceId ? `&device_id=${encodeURIComponent(deviceId)}` : ""}`;
  return `${base}/ws?${q}`;
}

/** The user's own invite link, same format as the phone app (QrCodes.kt). */
export function inviteLink(username: string): string {
  return `${API_URL}/invite/${encodeURIComponent(username)}`;
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface Session {
  token: string;
  username: string;
  user_id: string;
  expires_at: number;
}

export interface Profile {
  username: string;
  display_name: string | null;
  has_avatar: boolean;
}

export interface Presence {
  username: string;
  online: boolean;
  last_seen_at: number | null;
}

export interface Group {
  group_id: string;
  name: string;
  members: string[];
  created_at: number;
  has_photo: boolean;
  photo_version: number;
  creator: string;
  nicknames: Record<string, string>;
}

export interface StoryItem {
  id: string;
  author_username: string;
  author_display_name: string | null;
  author_has_avatar: boolean;
  kind: string; // "text" | "photo" | "video"
  text: string | null;
  key_envelope: string | null;
  media_url: string | null;
  visibility: string;
  created_at: number;
  expires_at: number;
  view_count?: number;
  viewed_by_me?: boolean;
}

export type ChatKind = "dm" | "group" | "note";
export type MsgStatus = "pending" | "sent" | "delivered" | "read";

export interface MediaInfo {
  mediaId: string;
  mediaKind: string; // image | video | voice | document | drawing
  /** Decrypted media key material (b64url JSON). Absent until the
   * envelope's media_key has been decrypted, or when it cannot be. */
  material?: string;
  fileName?: string;
  durationSec?: number;
  waveform?: number[];
  viewOnce?: boolean;
  /** View-once media already opened on this device. */
  viewed?: boolean;
  /** Own media still uploading / failed to send (retryable). */
  state?: "uploading" | "failed";
}

export interface ChatMessage {
  id: string;
  chatId: string; // "dm:<username>" | "group:<group_id>" | "note:self"
  chatKind: ChatKind;
  from: string; // sender username
  fromId?: string; // sender user-id (ws frames)
  text: string;
  kind: string; // "message" | "group" | "request" | "accept" | ...
  ts: number;
  mine: boolean;
  status?: MsgStatus;
  /** True when the envelope was phone E2EE ciphertext the web cannot decrypt. */
  encrypted?: boolean;
  /** True when this message was decrypted here with the web's own E2EE keys. */
  e2ee?: boolean;
  media?: MediaInfo;
  /** Deleted for everyone: a tombstone bubble replaces the content. */
  deleted?: boolean;
  edited?: boolean;
  /** username -> emoji */
  reactions?: Record<string, string>;
}

/** Chat-list / placeholder label for a media kind. */
export function mediaLabel(mediaKind: string): string {
  switch (mediaKind) {
    case "image":
    case "drawing":
      return "Photo";
    case "video":
      return "Video";
    case "voice":
      return "Voice message";
    case "document":
      return "Document";
    case "sticker":
      return "Sticker";
    case "contact":
      return "Contact";
    default:
      return "Media";
  }
}

/** MIME type for decrypted media bytes, from the file name. */
export function mediaMime(mediaKind: string, fileName = ""): string {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  const byExt: Record<string, string> = {
    webp: "image/webp",
    gif: "image/gif",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    mp4: "video/mp4",
    webm: "video/webm",
    mov: "video/quicktime",
    m4a: "audio/mp4",
    mp3: "audio/mpeg",
    ogg: "audio/ogg",
    opus: "audio/ogg",
    wav: "audio/wav",
    pdf: "application/pdf",
    txt: "text/plain",
    zip: "application/zip",
  };
  if (byExt[ext]) return byExt[ext];
  switch (mediaKind) {
    case "image":
    case "drawing":
      return "image/webp";
    case "video":
      return "video/mp4";
    case "voice":
      return "audio/mp4";
    default:
      return "application/octet-stream";
  }
}

const STICKER_EXT: Record<string, string> = {
  default: "png",
  animated: "webp",
  cats: "webp",
  mice: "webp",
};

/** "sticker:<pack>:<name>" (StickerCatalog.kt) → bundled asset path. */
export function stickerAsset(text: string): string | null {
  const parts = text.split(":");
  if (parts.length !== 3 || parts[0] !== "sticker") return null;
  const ext = STICKER_EXT[parts[1]];
  if (!ext || !/^[a-z]+$/.test(parts[2])) return null;
  return `/stickers/${parts[1]}/${parts[2]}.${ext}`;
}

/** Contact card JSON (buildContactCard in Models.kt). */
export function parseContactCard(text: string): { name: string; phones: string[] } | null {
  try {
    const j = JSON.parse(text) as { tabut_contact?: unknown; name?: unknown; phones?: unknown };
    if (j.tabut_contact !== true) return null;
    return {
      name: typeof j.name === "string" && j.name ? j.name : "Contact",
      phones: Array.isArray(j.phones) ? j.phones.filter((x): x is string => typeof x === "string") : [],
    };
  } catch {
    return null;
  }
}

export interface ChatMeta {
  id: string; // "dm:<username>" | "group:<group_id>"
  kind: ChatKind;
  title: string;
  peerUsername?: string; // dm only
  memberCount?: number; // group only
  lastMessage?: string;
  lastTs?: number;
  unread?: number;
}

export interface Buddy {
  username: string;
  displayName?: string | null;
  addedAt: number;
}

export interface BuddyRequest {
  username: string;
  text: string;
  ts: number;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// ---------------------------------------------------------------------------
// Username rule — exactly the phone app's (SettingsScreen.kt):
// 4-32 lowercase letters, digits, dots or underscores, starting with a letter.
// ---------------------------------------------------------------------------

export const USERNAME_RE = /^[a-z][a-z0-9._]{3,31}$/;

export function validateUsername(u: string): string | null {
  if (!USERNAME_RE.test(u)) {
    return "Use 4-32 lowercase letters, digits, dots or underscores, starting with a letter.";
  }
  return null;
}

// ---------------------------------------------------------------------------
// Session + local stores (localStorage)
// ---------------------------------------------------------------------------

const SESSION_KEY = "tabut.session.v1";
const DM_CHATS_KEY = "tabut.dmChats.v1";
const MSGS_KEY = "tabut.messages.v1";
const BUDDIES_KEY = "tabut.buddies.v1";
const REQUESTS_KEY = "tabut.requests.v1";
const NICKNAMES_KEY = "tabut.nicknames.v1";
const MUTED_KEY = "tabut.muted.v1";
const SCREEN_PROTECT_KEY = "tabut.screenprotect.v1";
const MAX_STORED_MSGS_PER_CHAT = 200;

export function loadSession(): Session | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Session;
    if (!s.token || !s.username) return null;
    return s;
  } catch {
    return null;
  }
}

export function saveSession(s: Session): void {
  localStorage.setItem(SESSION_KEY, JSON.stringify(s));
}

export function clearSession(): void {
  localStorage.removeItem(SESSION_KEY);
}

function loadJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full — data stays in memory only.
  }
}

export function loadDmChats(): ChatMeta[] {
  return loadJson<ChatMeta[]>(DM_CHATS_KEY, []);
}
export function saveDmChats(chats: ChatMeta[]): void {
  saveJson(DM_CHATS_KEY, chats);
}

export function loadMessages(chatId: string): ChatMessage[] {
  const all = loadJson<Record<string, ChatMessage[]>>(MSGS_KEY, {});
  return all[chatId] ?? [];
}

export function saveMessages(chatId: string, msgs: ChatMessage[]): void {
  const all = loadJson<Record<string, ChatMessage[]>>(MSGS_KEY, {});
  all[chatId] = msgs.slice(-MAX_STORED_MSGS_PER_CHAT);
  saveJson(MSGS_KEY, all);
}

export function loadBuddies(): Buddy[] {
  return loadJson<Buddy[]>(BUDDIES_KEY, []);
}
export function saveBuddies(b: Buddy[]): void {
  saveJson(BUDDIES_KEY, b);
}

export function loadRequests(): BuddyRequest[] {
  return loadJson<BuddyRequest[]>(REQUESTS_KEY, []);
}
export function saveRequests(r: BuddyRequest[]): void {
  saveJson(REQUESTS_KEY, r);
}

export function loadNicknames(): Record<string, string> {
  return loadJson<Record<string, string>>(NICKNAMES_KEY, {});
}
export function saveNicknames(n: Record<string, string>): void {
  saveJson(NICKNAMES_KEY, n);
}

export function loadMuted(): Record<string, boolean> {
  return loadJson<Record<string, boolean>>(MUTED_KEY, {});
}
export function saveMuted(m: Record<string, boolean>): void {
  saveJson(MUTED_KEY, m);
}

export function loadScreenProtect(): Record<string, boolean> {
  return loadJson<Record<string, boolean>>(SCREEN_PROTECT_KEY, {});
}
export function saveScreenProtect(m: Record<string, boolean>): void {
  saveJson(SCREEN_PROTECT_KEY, m);
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

async function parseError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string; message?: string };
    return data.error ?? data.message ?? `Server error (${res.status})`;
  } catch {
    return `Server error (${res.status})`;
  }
}

export async function apiFetch<T>(
  path: string,
  opts: { method?: string; token?: string; body?: unknown; timeoutMs?: number } = {},
): Promise<T> {
  // Content-Type only with a body (v1.4.32): a plain GET stays a
  // CORS "simple request" — no preflight round-trip for the
  // health check to hang on while the server wakes.
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (opts.token) headers["Authorization"] = `Bearer ${opts.token}`;
  let res: Response;
  try {
    // Hard 15s timeout (v1.4.32): a request sent while the free
    // server sleeps can hang for minutes instead of failing —
    // the landing footer then sat on "Waking server…" forever
    // even after the QR already worked, because the health
    // loop was still awaiting that first fetch. Aborting turns
    // the hang into a normal failure the retry loops heal from.
    // (Media/avatar transfers use their own fetch, not this.)
    res = await fetch(`${API_URL}${path}`, {
      method: opts.method ?? "GET",
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(opts.timeoutMs ?? 15000),
    });
  } catch {
    throw new ApiError(0, "Could not reach the Tabut server. Check your internet connection.");
  }
  if (res.status === 401) {
    throw new ApiError(401, "Session expired — please log in again.");
  }
  if (!res.ok) {
    throw new ApiError(res.status, await parseError(res));
  }
  return (await res.json()) as T;
}

export interface HealthRes {
  status: string;
  version: string;
  phase?: number;
}

export async function getHealth(): Promise<HealthRes> {
  // Shorter timeout (v1.4.33): the footer retries every 3s
  // while the server wakes, so a hung health fetch must give
  // up fast instead of holding the "Waking server…" state.
  return apiFetch<HealthRes>("/health", { timeoutMs: 8000 });
}

export interface LoginRes {
  user_id: string;
  username: string;
  token: string;
  expires_at: number;
  recovery_pending: boolean;
}

export async function login(username: string, password: string): Promise<LoginRes> {
  return apiFetch<LoginRes>("/login", {
    method: "POST",
    body: { username, password },
  });
}

export type UserFormRes = {
  created: boolean;
  user_id: string;
  username: string;
  token: string;
  expires_at: number;
  recovery_pending: boolean;
};

// Mirror the phone's placeholderPublicKey() (ApiClient.kt): 32 crypto-random
// bytes, standard base64. Only used when CREATING an account — the real E2EE
// identity key is uploaded separately via POST /keys, exactly like the phone.
function placeholderPublicKey(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let s = "";
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s);
}

// The phone's ONE auth call (POST /auth/user-form, userform.rs): the server
// decides — exists + password matches → login (created=false); does not
// exist → creates the account exactly like POST /register (created=true);
// exists + wrong password → 401. An existing account can never be
// re-registered through this endpoint.
export async function userForm(username: string, password: string): Promise<UserFormRes> {
  return apiFetch<UserFormRes>("/auth/user-form", {
    method: "POST",
    body: { username, password, public_key: placeholderPublicKey() },
  });
}

// Phone validation rules (Models.kt usernameError/passwordError), mirrored
// exactly so the web rejects the same names the phone and server reject.
export function usernameError(value: string): string | null {
  const name = value.trim();
  if (name.length < 4 || name.length > 32) return "Username must be 4-32 characters.";
  if (!/^[a-z][a-z0-9._]*$/.test(name))
    return "Lowercase letters, digits, dot and underscore only. Must not start with a digit.";
  return null;
}

export function passwordError(value: string): string | null {
  return value.length < 4 ? "Password must be at least 4 characters." : null;
}

export async function userExists(username: string): Promise<boolean> {
  try {
    const r = await apiFetch<{ exists: boolean }>(
      `/users/${encodeURIComponent(username)}/exists`,
    );
    return r.exists === true;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return false;
    throw e;
  }
}

export async function getProfile(username: string): Promise<Profile> {
  return apiFetch<Profile>(`/users/${encodeURIComponent(username)}/profile`);
}

export async function getPresence(username: string): Promise<Presence> {
  return apiFetch<Presence>(`/users/${encodeURIComponent(username)}/presence`);
}

export async function setDisplayName(token: string, displayName: string): Promise<void> {
  await apiFetch("/users/me/display-name", {
    method: "POST",
    token,
    body: { display_name: displayName },
  });
}

export async function setUsername(token: string, username: string): Promise<string> {
  const r = await apiFetch<{ username: string }>("/users/me/username", {
    method: "POST",
    token,
    body: { username },
  });
  return r.username ?? username;
}

export async function deleteAvatar(token: string): Promise<void> {
  const res = await fetch(`${API_URL}/users/me/avatar`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) throw new ApiError(401, "Session expired — please log in again.");
  if (!res.ok) throw new ApiError(res.status, await parseError(res));
}

export async function uploadAvatar(token: string, file: File): Promise<void> {
  const buf = await file.arrayBuffer();
  const res = await fetch(`${API_URL}/users/me/avatar`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": file.type || "image/jpeg",
    },
    body: buf,
  });
  if (res.status === 401) throw new ApiError(401, "Session expired — please log in again.");
  if (!res.ok) throw new ApiError(res.status, await parseError(res));
}

// Recovery words (v1.4.47): the phone's rule (Models.kt
// recoveryWordsError) mirrored exactly — 1–3 words, 3–64
// characters once normalised (trimmed, lowercased, runs of
// whitespace collapsed to one space).
export function normalizeRecoveryWords(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export function recoveryWordsError(value: string): string | null {
  const words = normalizeRecoveryWords(value);
  if (!words) return "Choose 1–3 recovery words.";
  if (words.split(" ").length > 3) return "Use at most 3 words.";
  if (words.length < 3 || words.length > 64)
    return "Recovery words must be 3–64 characters.";
  return null;
}

export async function recoveryWordsStatus(token: string): Promise<boolean> {
  const r = await apiFetch<{ set: boolean }>("/recovery/words/status", { token });
  return r.set === true;
}

export async function setRecoveryWords(
  token: string,
  words: string,
  password: string,
): Promise<void> {
  await apiFetch("/recovery/secret/set", {
    method: "POST",
    token,
    body: { recovery_words: words, password },
  });
}

export async function deleteAccount(username: string, words: string): Promise<void> {
  await apiFetch("/account/delete", {
    method: "POST",
    body: { username, recovery_words: words },
  });
}

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

export async function listMyGroups(token: string): Promise<Group[]> {
  const r = await apiFetch<{ groups: Group[] }>("/groups/mine", { token });
  return r.groups ?? [];
}

export async function getGroup(token: string, groupId: string): Promise<Group> {
  return apiFetch<Group>(`/groups/${encodeURIComponent(groupId)}`, { token });
}

export async function createGroup(
  token: string,
  name: string,
  members: string[],
): Promise<{ group_id: string; name: string; members: string[] }> {
  return apiFetch("/groups", { method: "POST", token, body: { name, members } });
}

export async function sendGroupMessage(
  token: string,
  groupId: string,
  text: string,
  media?: { mediaKind: string; mediaId: string; fileName?: string; durationSec?: number; waveform?: string },
  mid?: string,
): Promise<void> {
  await apiFetch(`/groups/${encodeURIComponent(groupId)}/messages`, {
    method: "POST",
    token,
    body: {
      text,
      ...(mid ? { mid } : {}),
      ...(media
        ? {
            media_kind: media.mediaKind,
            ...(media.mediaId ? { media_id: media.mediaId } : {}),
            ...(media.fileName ? { file_name: media.fileName } : {}),
            ...(media.durationSec ? { duration_sec: media.durationSec } : {}),
            ...(media.waveform ? { waveform: media.waveform } : {}),
          }
        : {}),
    },
  });
}

export async function renameGroup(token: string, groupId: string, name: string): Promise<void> {
  await apiFetch(`/groups/${encodeURIComponent(groupId)}/rename`, {
    method: "POST",
    token,
    body: { name },
  });
}

export async function addGroupMember(
  token: string,
  groupId: string,
  username: string,
): Promise<void> {
  await apiFetch(`/groups/${encodeURIComponent(groupId)}/members`, {
    method: "POST",
    token,
    body: { username },
  });
}

export async function leaveGroup(token: string, groupId: string): Promise<void> {
  await apiFetch(`/groups/${encodeURIComponent(groupId)}/leave`, {
    method: "POST",
    token,
    body: {},
  });
}

export async function createGroupInvite(token: string, groupId: string): Promise<string> {
  const r = await apiFetch<{ code: string; invite_code?: string }>(
    `/groups/${encodeURIComponent(groupId)}/invite`,
    { method: "POST", token, body: {} },
  );
  return r.code ?? r.invite_code ?? "";
}

export async function joinGroupViaInvite(token: string, code: string): Promise<unknown> {
  return apiFetch(`/group-invite/${encodeURIComponent(code)}/join`, {
    method: "POST",
    token,
    body: {},
  });
}

// ---------------------------------------------------------------------------
// Stories
// ---------------------------------------------------------------------------

export async function getStoriesFeed(token: string): Promise<StoryItem[]> {
  const r = await apiFetch<{ stories: StoryItem[] }>("/stories/feed", { token });
  return r.stories ?? [];
}

export async function createStory(
  token: string,
  input: { kind: string; text: string; keyEnvelope?: string; mediaId?: string; visibleTo?: string[] },
): Promise<void> {
  await apiFetch("/stories", {
    method: "POST",
    token,
    body: {
      kind: input.kind,
      text: input.text,
      visibility: "friends",
      // The server's audience is this snapshot (empty = author
      // only), so send exactly who the envelope was sealed for.
      visible_to: input.visibleTo ?? [],
      ...(input.mediaId ? { media_id: input.mediaId } : {}),
      ...(input.keyEnvelope ? { key_envelope: input.keyEnvelope } : {}),
    },
  });
}

export async function viewStory(token: string, storyId: string): Promise<void> {
  await apiFetch(`/stories/${encodeURIComponent(storyId)}/view`, {
    method: "POST",
    token,
    body: {},
  });
}

export async function deleteStory(token: string, storyId: string): Promise<void> {
  const res = await fetch(`${API_URL}/stories/${encodeURIComponent(storyId)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) throw new ApiError(401, "Session expired — please log in again.");
  if (!res.ok) throw new ApiError(res.status, await parseError(res));
}

export async function getStoryViewers(
  token: string,
  storyId: string,
): Promise<{ username: string; viewed_at?: number }[]> {
  const r = await apiFetch<{ viewers: { username: string; viewed_at?: number }[] }>(
    `/stories/${encodeURIComponent(storyId)}/viewers`,
    { token },
  );
  return r.viewers ?? [];
}

/** Fetch story media with auth and return a blob URL (revoke after use). */
export async function fetchStoryMediaBytes(token: string, storyId: string): Promise<Uint8Array> {
  const res = await fetch(`${API_URL}/stories/${encodeURIComponent(storyId)}/media`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) throw new ApiError(401, "Session expired — please log in again.");
  if (!res.ok) throw new ApiError(res.status, await parseError(res));
  return new Uint8Array(await res.arrayBuffer());
}

export async function fetchStoryMediaBlob(token: string, storyId: string): Promise<string> {
  const res = await fetch(`${API_URL}/stories/${encodeURIComponent(storyId)}/media`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) throw new ApiError(401, "Session expired — please log in again.");
  if (!res.ok) throw new ApiError(res.status, await parseError(res));
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

// ---------------------------------------------------------------------------
// Calls — the server only mints LiveKit tokens (503 when LiveKit is not
// configured on Render). The app tries these paths in order; web does the
// same, with the same request body the app sends.
// ---------------------------------------------------------------------------

export interface CallTokenRes {
  token: string;
  url?: string;
}

export async function getCallToken(
  token: string,
  room: string,
  username: string,
): Promise<CallTokenRes> {
  const body = {
    room,
    room_name: room,
    participant: username,
    identity: username,
    display_name: username,
    username,
    is_video: false,
    kind: "audio",
    video: false,
  };
  let lastError: ApiError = new ApiError(404, "LiveKit token endpoint is unavailable.");
  for (const path of ["calls/token", "livekit/token", "calls/livekit/token", "rtc/token"]) {
    try {
      const data = await apiFetch<{
        token?: string;
        access_token?: string;
        url?: string;
        livekit_url?: string;
        ws_url?: string;
      }>(`/${path}`, { method: "POST", token, body });
      const accessToken = data.token ?? data.access_token ?? "";
      if (!accessToken) throw new ApiError(0, "LiveKit server returned no token.");
      return {
        token: accessToken,
        url: data.url ?? data.livekit_url ?? data.ws_url ?? undefined,
      };
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        lastError = e;
        continue;
      }
      throw e;
    }
  }
  throw lastError;
}

export function avatarUrl(username: string): string {
  return `${API_URL}/users/${encodeURIComponent(username)}/avatar`;
}

// ---------------------------------------------------------------------------
// Avatar resolution (v1.0.1) — the server serves avatar bytes as-is.
// Plain photos come back as image/* and a browser <img> renders them.
// But .tpe files (encrypted photos) come back as application/octet-stream:
// the phone app decrypts them with a key that lives ONLY on the phone
// (ChatRepository.kt decryptPhotoBytes, "avatar_key_<user>"). A browser
// can never render those bytes and the web cannot obtain the key, so an
// encrypted avatar shows as initials + a lock badge — that is correct
// behaviour, not a bug. Results are cached per username so the chat
// list does not re-fetch on every render.
// ---------------------------------------------------------------------------

export type AvatarState =
  | { status: "image"; url: string }
  | { status: "encrypted" }
  | { status: "none" };

const avatarCache = new Map<string, AvatarState>();
const avatarInflight = new Map<string, Promise<AvatarState>>();

export function getAvatarState(username: string): AvatarState | undefined {
  return avatarCache.get(username);
}

export function resolveAvatar(username: string): Promise<AvatarState> {
  const cached = avatarCache.get(username);
  if (cached) return Promise.resolve(cached);
  const inflight = avatarInflight.get(username);
  if (inflight) return inflight;
  const p: Promise<AvatarState> = fetch(avatarUrl(username))
    .then(async (res) => {
      let state: AvatarState;
      if (!res.ok) {
        state = { status: "none" };
      } else {
        const type = res.headers.get("Content-Type") ?? "";
        if (type.startsWith("image/")) {
          const blob = await res.blob();
          state = { status: "image", url: URL.createObjectURL(blob) };
        } else {
          // application/octet-stream (encrypted .tpe) or anything else
          // the browser cannot render as an image.
          state = { status: "encrypted" };
        }
      }
      avatarCache.set(username, state);
      return state;
    })
    .catch(() => {
      const state: AvatarState = { status: "none" };
      avatarCache.set(username, state);
      return state;
    })
    .finally(() => {
      avatarInflight.delete(username);
    });
  avatarInflight.set(username, p);
  return p;
}

// ---------------------------------------------------------------------------
// Multi-device (server 1.5.0) — this browser as a second device.
// The web has its own X25519 identity + prekeys (see src/lib/e2ee.ts).
// Register -> phone approves by scanning the QR (the QR code IS the
// device id) -> upload prekeys -> connect /ws?device_id=... . A device
// starts unapproved and is invisible to senders until the phone
// approves it. Full flow + spec: MULTIDEVICE.md in the server repo.
// ---------------------------------------------------------------------------

export interface DeviceEntry {
  device_id: string;
  name?: string | null;
  platform?: string | null;
  public_key: string;
  approved: boolean;
  created_at: number;
  last_seen_at?: number | null;
}

export async function registerDevice(
  token: string,
  body: { device_id?: string; name?: string; platform?: string; public_key: string },
): Promise<{ device_id: string; name?: string | null; platform?: string | null; approved: boolean; created_at: number }> {
  return apiFetch("/devices/register", { method: "POST", token, body });
}

export async function listDevices(token: string): Promise<DeviceEntry[]> {
  const r = await apiFetch<{ devices: DeviceEntry[] }>("/devices", { token });
  return r.devices ?? [];
}

export async function deleteDevice(token: string, deviceId: string): Promise<void> {
  await apiFetch(`/devices/${encodeURIComponent(deviceId)}`, { method: "DELETE", token });
}

/** POST /devices/:id/approve — approve one of my devices. The phone
 * calls this after scanning the link QR; the web calls it when this
 * browser is the account's primary (no approved device exists yet,
 * so it approves itself — v1.4.25) and from the Linked devices
 * sheet to approve another waiting browser. */
export async function approveDevice(token: string, deviceId: string): Promise<void> {
  await apiFetch(`/devices/${encodeURIComponent(deviceId)}/approve`, { method: "POST", token, body: {} });
}

export async function listUserDevices(username: string): Promise<{ device_id: string; public_key: string; platform?: string | null; approved: boolean }[]> {
  const r = await apiFetch<{ devices: { device_id: string; public_key: string; platform?: string | null; approved: boolean }[] }>(
    `/users/${encodeURIComponent(username)}/devices`,
  );
  return r.devices ?? [];
}

// ---------------------------------------------------------------------------
// Screen / camera share — POST /share/create, /share/join, /share/revoke
// (share.rs). The server only mints and validates the room; the media
// rides the relay. Viewer link format (Flutter share_service.dart):
// <base>/share/<roomId>?p=<password>. The link works until the host
// revokes it (10-year TTL, no time expiry).
// ---------------------------------------------------------------------------

export interface ShareSession {
  room_id: string;
  password: string;
  kind: string;
  viewer_username: string;
  expires_at: number;
}

export function shareViewerLink(roomId: string, password: string): string {
  return `${API_URL}/share/${encodeURIComponent(roomId)}?p=${encodeURIComponent(password)}`;
}

export async function createShare(
  token: string,
  kind: "screen" | "camera",
  viewerUsername = "*",
): Promise<ShareSession> {
  // password_hash omitted on purpose: the server generates a password
  // and returns it once (see share.rs).
  return apiFetch<ShareSession>("/share/create", {
    method: "POST",
    token,
    body: { viewer_username: viewerUsername, kind },
  });
}

export async function joinShare(
  token: string,
  roomId: string,
  password: string,
): Promise<{ room_id: string; kind: string; host_username: string; expires_at: number }> {
  return apiFetch("/share/join", {
    method: "POST",
    token,
    body: { room_id: roomId, password },
  });
}

export async function revokeShare(token: string, roomId: string): Promise<void> {
  await apiFetch("/share/revoke", {
    method: "POST",
    token,
    body: { room_id: roomId },
  });
}

export interface ParsedShareLink {
  roomId: string;
  password: string;
}

/** Parse a Tabut share link (same shapes the Kotlin app accepts). */
export function parseShareLink(input: string): ParsedShareLink | null {
  const raw = input.trim();
  if (!raw) return null;
  const m = /\/share\/([A-Za-z0-9_-]+)(?:\?p=|#)([A-Za-z0-9_%=-]+)/.exec(raw);
  if (m) {
    try {
      return { roomId: m[1], password: decodeURIComponent(m[2]) };
    } catch {
      return { roomId: m[1], password: m[2] };
    }
  }
  try {
    const u = new URL(raw);
    const parts = u.pathname.split("/").filter(Boolean);
    if (parts[0] === "share" && parts[1]) {
      return {
        roomId: parts[1],
        password: u.searchParams.get("p") ?? u.hash.replace(/^#/, ""),
      };
    }
  } catch {
    // Not a URL — fall through.
  }
  return null;
}

export function groupPhotoUrl(groupId: string, version = 0): string {
  return `${API_URL}/groups/${encodeURIComponent(groupId)}/photo?v=${version || Date.now()}`;
}

// ---------------------------------------------------------------------------
// Device link code — the exact format the phone scanner accepts
// (LinkedDevicesStore.kt parse()): `tabut://link-device/<CODE>?name=<name>`
// CODE: one path segment, [A-Za-z0-9_-]{4,64}. Anything else → the phone
// shows "This is not a device link code. Try again."
// Scanning records the device LOCALLY on the phone only — no network,
// no login, no chat sync. It does NOT sign the web in.
// ---------------------------------------------------------------------------

const LINK_CODE_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

export function randomLinkCode(length = 32): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => LINK_CODE_CHARS[b % LINK_CODE_CHARS.length]).join("");
}

export function deviceLinkUri(code: string, name = "Tabut Web", linkCode?: string): string {
  const base = `tabut://link-device/${code}?name=${encodeURIComponent(name)}`;
  return linkCode ? `${base}&code=${encodeURIComponent(linkCode)}` : base;
}

// ---------------------------------------------------------------------------
// QR-first linking (server 1.5.4) — the landing QR works before
// login: /link/start parks a pending link, the phone approves it
// by scanning, /link/status hands the session over exactly once.
// ---------------------------------------------------------------------------

export interface LinkStartRes {
  code: string;
  device_id: string;
  expires_in: number;
}

export type LinkStatusRes =
  | { status: "waiting" }
  | {
      status: "approved";
      username: string;
      user_id: string;
      token: string;
      expires_at: number;
      device_id: string;
    };

export async function linkStart(body: {
  device_id: string;
  name?: string;
  platform?: string;
  public_key: string;
}): Promise<LinkStartRes> {
  return apiFetch<LinkStartRes>("/link/start", { method: "POST", body });
}

export async function linkStatus(code: string): Promise<LinkStatusRes> {
  return apiFetch<LinkStatusRes>(`/link/status?code=${encodeURIComponent(code)}`);
}

// ---------------------------------------------------------------------------
// Envelopes — base64(JSON) the way the phone app sends them.
// Kinds (ChatService.kt): 'message' | 'request' | 'accept' | 'group' |
// 'delete' | 'edit' | 'react' | 'disappearing'. There is NO server
// endpoint for buddy requests — 'request' and 'accept' are just kinds
// of the same relayed envelope. There is NO 'decline' kind: declining
// is local-only on the phone, and on the web too.
// 1-1 messages from the web are PLAINTEXT JSON (the phone falls back
// to plaintext when text is not e2ee-prefixed). They are NOT
// end-to-end encrypted — the UI must say so honestly.
// ---------------------------------------------------------------------------

export const E2EE_PREFIXES = ["e2ee1.", "e2ee2.", "e2ee3."];

export function isE2eeText(text: string): boolean {
  return E2EE_PREFIXES.some((p) => text.startsWith(p));
}

export function encodeEnvelope(obj: Record<string, unknown>): string {
  const json = JSON.stringify(obj);
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin);
}

export interface DecodedEnvelope {
  from?: string;
  kind?: string;
  text?: string;
  group_id?: string;
  media_id?: string;
  media_kind?: string;
  media_key?: string;
  file_name?: string;
  duration_sec?: number;
  waveform?: string;
  view_once?: boolean;
  mid?: string;
  [key: string]: unknown;
}

export function decodeEnvelope(b64: string): DecodedEnvelope | null {
  try {
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);
    return JSON.parse(json) as DecodedEnvelope;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Media relay (media.rs) — chunked upload of ENCRYPTED blobs, exactly
// like ApiClient.kt uploadMedia: 4 MB chunks, X-Upload-Id /
// X-Chunk-Index / X-Total-Chunks headers, server kind image|video.
// The bytes are already AES-GCM ciphertext; the server never sees
// plaintext or the key material.
// ---------------------------------------------------------------------------

export async function uploadMedia(
  token: string,
  kind: string,
  bytes: Uint8Array,
  onProgress?: (sent: number, total: number) => void,
): Promise<string> {
  if (bytes.length === 0) throw new Error("Cannot upload an empty file.");
  const serverKind = kind === "image" ? "image" : "video";
  const chunkSize = 4 * 1024 * 1024;
  const totalChunks = Math.ceil(bytes.length / chunkSize);
  const uploadId = `u${Date.now()}${bytes.length}`;
  let mediaId = "";
  for (let index = 0; index < totalChunks; index++) {
    const start = index * chunkSize;
    const end = Math.min(start + chunkSize, bytes.length);
    const res = await fetch(`${API_URL}/media/upload?kind=${serverKind}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "X-Upload-Id": uploadId,
        "X-Chunk-Index": String(index),
        "X-Total-Chunks": String(totalChunks),
        "Content-Type": "application/octet-stream",
      },
      body: bytes.subarray(start, end) as BufferSource,
    });
    if (!res.ok) throw new Error(`Media upload failed (${res.status}).`);
    const j = (await res.json()) as { media_id?: string };
    if (j.media_id) mediaId = j.media_id;
    onProgress?.(end, bytes.length);
  }
  if (!mediaId) throw new Error("Media upload failed: no media id returned.");
  return mediaId;
}

export async function downloadMedia(token: string, mediaId: string): Promise<Uint8Array> {
  const res = await fetch(`${API_URL}/media/${encodeURIComponent(mediaId)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Could not download media (${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
}

export function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function formatTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const yesterday = new Date(now.getTime() - 86400000).toDateString() === d.toDateString();
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (sameDay) return time;
  if (yesterday) return `Yesterday ${time}`;
  return d.toLocaleDateString([], { day: "2-digit", month: "short" }) + " " + time;
}

export function formatChatTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  const diffDays = Math.floor((now.getTime() - d.getTime()) / 86400000);
  if (diffDays < 7) {
    return d.toLocaleDateString([], { weekday: "short" });
  }
  return d.toLocaleDateString([], { day: "2-digit", month: "short" });
}

export function formatLastSeen(lastSeenAt: number | null): string {
  if (!lastSeenAt) return "last seen a long time ago";
  const d = new Date(lastSeenAt * 1000);
  const now = new Date();
  const today = d.toDateString() === now.toDateString();
  const yesterday =
    new Date(now.getTime() - 86400000).toDateString() === d.toDateString();
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (today) return `last seen today at ${time}`;
  if (yesterday) return `last seen yesterday at ${time}`;
  return `last seen ${d.toLocaleDateString([], { day: "2-digit", month: "short" })} at ${time}`;
}
