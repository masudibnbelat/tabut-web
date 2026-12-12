// ---------------------------------------------------------------------------
// Tabut Web E2EE — per-device X25519 + Double Ratchet, byte-compatible with
// the phone app's E2eeService.kt (Tabut app 3.13.6,
// app/src/main/kotlin/com/example/app/data/remote/E2eeService.kt).
//
// The web is a real second device (server 1.5.0): it has its OWN X25519
// identity keypair + signed/one-time prekeys, registered per device. A
// sender encrypts once per recipient device. The server never sees
// plaintext — it only stores public keys and forwards opaque envelopes.
//
// BYTE-COMPATIBILITY — every primitive mirrors the Kotlin code exactly:
//   X25519            noble-curves (WebCrypto has no X25519)
//   HKDF-SHA256       manual HMAC expand (Kotlin hkdf(): salt null/empty
//                     -> 32 zero bytes; T(i) = HMAC(PRK, T(i-1)||info||i))
//   HMAC-SHA256       chainStep / kdfRoot
//   AES-256-GCM       WebCrypto, 12-byte nonce, 16-byte tag, NO AAD
//   base64url         no padding, URL-safe alphabet (Kotlin b64url)
//   base64 (std)      with padding — server public_key fields + the
//                     persisted ratchet-state JSON (Kotlin b64/b64n)
//   Wire format       pack(): "e2ee3.<spkId>.<opkId>." or "e2ee2.", then
//                     b64url(dhPub).counter.b64url(nonce).b64url(ct).b64url(tag)
//   Labels            "tabut-x3dh-v1", "tabut-ratchet-root-v2",
//                     "tabut-e2ee-v1", "tabut-ratchet-v2", "tabut-self-v1"
//   Ratchet state     same JSON field names as RatchetState.toJson()
//                     (null fields are omitted, like org.json put(null))
//   Prekeys           signed prekey id 1 + one-time prekeys, same as
//                     E2eeService.ensurePrekeys (50 on first upload)
//   Simultaneous init the lexicographically smaller username wins
//                     (the loser adopts the winner's session)
//
// Deliberate differences from the phone (documented, not bugs):
// - The phone stores keys in EncryptedSharedPreferences; a browser has
//   no equivalent. Identity + prekey seeds + ratchet state live in
//   localStorage, plaintext in the user's own browser profile — the
//   same storage the login token already uses. Anyone with access to
//   the browser profile can read them. That is the honest trade-off
//   of a web client; the README says so.
// - No X3DH against the phone's LEGACY identity: the receiver derives
//   DH1 from the sender's identity key as fetched from /keys, and the
//   web's identity is its device key, not the phone's. So web -> phone
//   (old app, legacy slot only) stays plaintext, labelled NOT E2EE,
//   until the phone app registers as a device. See README.
// - The server's delivered frames carry no sender device id, so
//   decryptFrom() trial-decrypts across the sender's approved device
//   identities (usually 1) and commits only the attempt that passes
//   the AES-GCM check — exactly the transactional pattern Kotlin
//   uses (work on a copy, commit only on success).
// ---------------------------------------------------------------------------

import { x25519 } from "@noble/curves/ed25519";
import { apiFetch, randomLinkCode } from "./tabut.ts";

// ---------------------------------------------------------------------------
// Small byte helpers
// ---------------------------------------------------------------------------

export function b64urlEncode(bytes: Uint8Array): string {
  let bin = "";
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlDecode(value: string): Uint8Array {
  const std = value.replace(/-/g, "+").replace(/_/g, "/");
  const pad = std.length % 4 === 0 ? "" : "=".repeat(4 - (std.length % 4));
  const bin = atob(std + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** Standard base64 with padding (server public_key fields, ratchet JSON). */
export function b64Encode(bytes: Uint8Array): string {
  let bin = "";
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin);
}

export function b64Decode(value: string): Uint8Array {
  const bin = atob(value);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function bytesEqual(a: Uint8Array | null | undefined, b: Uint8Array | null | undefined): boolean {
  if (!a || !b) return a === b;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

export function randomBytes(count: number): Uint8Array {
  const out = new Uint8Array(count);
  crypto.getRandomValues(out);
  return out;
}

function utf8(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

// ---------------------------------------------------------------------------
// Primitives — mirrors E2eeService.kt (hkdf / hmac / aesGcm / x25519)
// ---------------------------------------------------------------------------

/** HMAC-SHA256 via WebCrypto. */
export async function hmacSha256(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", key as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, data as BufferSource);
  return new Uint8Array(sig);
}

/**
 * HKDF-SHA256, exactly like Kotlin hkdf(): salt null/empty -> 32 zero
 * bytes; PRK = HMAC(salt, IKM); T(i) = HMAC(PRK, T(i-1) || info || i).
 */
export async function hkdf(
  ikm: Uint8Array,
  salt: Uint8Array | null,
  info: Uint8Array,
  length: number,
): Promise<Uint8Array> {
  const effectiveSalt = !salt || salt.length === 0 ? new Uint8Array(32) : salt;
  const prk = await hmacSha256(effectiveSalt, ikm);
  const out = new Uint8Array(length);
  let prev: Uint8Array = new Uint8Array(0);
  let filled = 0;
  let counter = 1;
  while (filled < length) {
    const t = await hmacSha256(prk, concat(prev, info, new Uint8Array([counter])));
    const take = Math.min(t.length, length - filled);
    out.set(t.subarray(0, take), filled);
    filled += take;
    prev = t;
    counter++;
  }
  return out;
}

export async function aesGcmEncrypt(
  key: Uint8Array,
  plaintext: Uint8Array,
  nonce: Uint8Array = randomBytes(12),
): Promise<{ ciphertext: Uint8Array; nonce: Uint8Array; tag: Uint8Array }> {
  const k = await crypto.subtle.importKey("raw", key as BufferSource, { name: "AES-GCM" }, false, ["encrypt"]);
  const raw = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce as BufferSource, tagLength: 128 }, k, plaintext as BufferSource),
  );
  // WebCrypto appends the 16-byte tag to the ciphertext, like Kotlin's
  // Cipher.doFinal (ct || tag).
  return {
    ciphertext: new Uint8Array(raw.subarray(0, raw.length - 16)),
    nonce: new Uint8Array(nonce),
    tag: new Uint8Array(raw.subarray(raw.length - 16)),
  };
}

export async function aesGcmDecrypt(
  key: Uint8Array,
  nonce: Uint8Array,
  ciphertext: Uint8Array,
  tag: Uint8Array,
): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", key as BufferSource, { name: "AES-GCM" }, false, ["decrypt"]);
  const out = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: nonce as BufferSource, tagLength: 128 },
    k,
    concat(ciphertext, tag) as BufferSource,
  );
  return new Uint8Array(out);
}

// ---------------------------------------------------------------------------
// Media bytes — mirror of E2eeService.kt generateMediaKeyMaterial /
// encryptMediaBytes / decryptMediaBytes. The material is
// b64url(JSON {k: b64(32-byte key), n: b64(12-byte nonce), f?, d?, w?});
// the stored file is nonce(12) || ciphertext || tag(16), AES-256-GCM.
// The material itself travels E2EE-sealed in the envelope's media_key.
// ---------------------------------------------------------------------------

export interface MediaMaterial {
  key: Uint8Array;
  nonce: Uint8Array;
  fileName: string;
  durationSec: number;
  waveform: number[];
}

export function generateMediaMaterial(fileName = "", durationSec = 0, waveform: number[] = []): string {
  const j: Record<string, unknown> = {
    k: b64Encode(randomBytes(32)),
    n: b64Encode(randomBytes(12)),
  };
  if (fileName) j.f = fileName;
  if (durationSec > 0) j.d = durationSec;
  if (waveform.length > 0) {
    j.w = waveform.map((v) => String(Math.trunc(Math.min(1, Math.max(0, v)) * 9))).join("");
  }
  return b64urlEncode(new TextEncoder().encode(JSON.stringify(j)));
}

export function parseMediaMaterial(material: string): MediaMaterial {
  const j = JSON.parse(new TextDecoder().decode(b64urlDecode(material))) as {
    k?: string;
    n?: string;
    f?: string;
    d?: number;
    w?: string;
  };
  const key = b64Decode(j.k ?? "");
  const nonce = b64Decode(j.n ?? "");
  if (key.length !== 32 || nonce.length !== 12) throw new E2eeError("e2ee media: bad key");
  return {
    key,
    nonce,
    fileName: typeof j.f === "string" ? j.f : "",
    durationSec: typeof j.d === "number" ? j.d : 0,
    waveform: typeof j.w === "string" ? j.w.split("").map((c) => (Number(c) || 0) / 9) : [],
  };
}

export async function encryptMediaBytes(bytes: Uint8Array, material: string): Promise<Uint8Array> {
  const parsed = parseMediaMaterial(material);
  const box = await aesGcmEncrypt(parsed.key, bytes, parsed.nonce);
  return concat(box.nonce, box.ciphertext, box.tag);
}

export async function decryptMediaBytes(bytes: Uint8Array, material: string): Promise<Uint8Array> {
  if (bytes.length < 28) throw new E2eeError("e2ee media: file too short");
  const parsed = parseMediaMaterial(material);
  return aesGcmDecrypt(
    parsed.key,
    bytes.subarray(0, 12),
    bytes.subarray(12, bytes.length - 16),
    bytes.subarray(bytes.length - 16),
  );
}

function x25519Dh(priv: Uint8Array, pub: Uint8Array): Uint8Array {
  return x25519.getSharedSecret(priv, pub);
}

function publicFromPrivate(priv: Uint8Array): Uint8Array {
  return x25519.getPublicKey(priv);
}

// ---------------------------------------------------------------------------
// Wire format — pack() / parse (E2eeService.kt)
// ---------------------------------------------------------------------------

export interface ParsedWire {
  isV3: boolean;
  spkId: number;
  opkId: number;
  senderDh: Uint8Array;
  counter: number;
  nonce: Uint8Array;
  ciphertext: Uint8Array;
  tag: Uint8Array;
}

export function packWire(
  box: { ciphertext: Uint8Array; nonce: Uint8Array; tag: Uint8Array },
  dhPub: Uint8Array,
  counter: number,
  spkId: number,
  opkId: number,
): string {
  const prefix = spkId !== 0 ? `e2ee3.${spkId}.${opkId}.` : "e2ee2.";
  return (
    prefix +
    b64urlEncode(dhPub) +
    `.${counter}.` +
    b64urlEncode(box.nonce) +
    "." +
    b64urlEncode(box.ciphertext) +
    "." +
    b64urlEncode(box.tag)
  );
}

export function parseWire(wire: string): ParsedWire {
  const isV3 = wire.startsWith("e2ee3.");
  const prefix = isV3 ? "e2ee3." : "e2ee2.";
  if (!wire.startsWith(prefix)) throw new Error("e2ee: not an e2ee2/e2ee3 envelope");
  const parts = wire.slice(prefix.length).split(".");
  if (parts.length !== (isV3 ? 7 : 5)) throw new Error("e2ee: bad envelope");
  const spkId = isV3 ? parseInt(parts[0], 10) : 0;
  const opkId = isV3 ? parseInt(parts[1], 10) : 0;
  if (isV3 && (Number.isNaN(spkId) || Number.isNaN(opkId))) throw new Error("bad spk/opk");
  const senderDh = b64urlDecode(parts[isV3 ? 2 : 0]);
  const counter = parseInt(parts[isV3 ? 3 : 1], 10);
  if (Number.isNaN(counter) || counter < 0) throw new Error("bad counter");
  return {
    isV3,
    spkId,
    opkId,
    senderDh,
    counter,
    nonce: b64urlDecode(parts[isV3 ? 4 : 2]),
    ciphertext: b64urlDecode(parts[isV3 ? 5 : 3]),
    tag: b64urlDecode(parts[isV3 ? 6 : 4]),
  };
}

// ---------------------------------------------------------------------------
// Ratchet state — same JSON shape as Kotlin RatchetState.toJson().
// Null/undefined fields are omitted on save (org.json put(null) drops
// the key) and read back as null.
// ---------------------------------------------------------------------------

export interface RatchetState {
  root: Uint8Array;
  myDhPriv: Uint8Array;
  myDhPub: Uint8Array;
  sendChain: Uint8Array | null;
  recvChain: Uint8Array | null;
  sendCounter: number;
  recvCounter: number;
  peerDhPub: Uint8Array | null;
  needsRatchet: boolean;
  skipped: Map<number, Uint8Array>;
  prevRecvChain: Uint8Array | null;
  prevRecvCounter: number;
  prevRecvDhPub: Uint8Array | null;
  prevSkipped: Map<number, Uint8Array>;
  x3dhSpkPub: Uint8Array | null;
  x3dhSpkId: number;
  x3dhOpkId: number;
  prevRoot: Uint8Array | null;
  prevMyDhPriv: Uint8Array | null;
}

function newRatchetState(root: Uint8Array, dhPriv: Uint8Array, dhPub: Uint8Array): RatchetState {
  return {
    root,
    myDhPriv: dhPriv,
    myDhPub: dhPub,
    sendChain: null,
    recvChain: null,
    sendCounter: 0,
    recvCounter: 0,
    peerDhPub: null,
    needsRatchet: false,
    skipped: new Map(),
    prevRecvChain: null,
    prevRecvCounter: 0,
    prevRecvDhPub: null,
    prevSkipped: new Map(),
    x3dhSpkPub: null,
    x3dhSpkId: 0,
    x3dhOpkId: 0,
    prevRoot: null,
    prevMyDhPriv: null,
  };
}

function cloneState(s: RatchetState): RatchetState {
  return {
    ...s,
    skipped: new Map(s.skipped),
    prevSkipped: new Map(s.prevSkipped),
  };
}

function stateToJson(s: RatchetState): string {
  const o: Record<string, unknown> = {
    root: b64Encode(s.root),
    myDhPriv: b64Encode(s.myDhPriv),
    myDhPub: b64Encode(s.myDhPub),
    sendCounter: s.sendCounter,
    recvCounter: s.recvCounter,
    needsRatchet: s.needsRatchet,
    prevRecvCounter: s.prevRecvCounter,
    x3dhSpkId: s.x3dhSpkId,
    x3dhOpkId: s.x3dhOpkId,
  };
  const put = (k: string, v: Uint8Array | null) => {
    if (v) o[k] = b64Encode(v);
  };
  put("sendChain", s.sendChain);
  put("recvChain", s.recvChain);
  put("peerDhPub", s.peerDhPub);
  put("prevRecvChain", s.prevRecvChain);
  put("prevRecvDhPub", s.prevRecvDhPub);
  put("x3dhSpkPub", s.x3dhSpkPub);
  put("prevRoot", s.prevRoot);
  put("prevMyDhPriv", s.prevMyDhPriv);
  const skippedObj: Record<string, string> = {};
  s.skipped.forEach((v, k) => {
    skippedObj[String(k)] = b64Encode(v);
  });
  o["skipped"] = skippedObj;
  const prevSkippedObj: Record<string, string> = {};
  s.prevSkipped.forEach((v, k) => {
    prevSkippedObj[String(k)] = b64Encode(v);
  });
  o["prevSkipped"] = prevSkippedObj;
  return JSON.stringify(o);
}

function stateFromJson(raw: string): RatchetState | null {
  try {
    const j = JSON.parse(raw) as Record<string, unknown>;
    const unb = (v: unknown): Uint8Array | null => {
      if (typeof v !== "string" || v === "") return null;
      try {
        return b64Decode(v);
      } catch {
        return null;
      }
    };
    const readSkipped = (v: unknown): Map<number, Uint8Array> => {
      const out = new Map<number, Uint8Array>();
      if (v && typeof v === "object") {
        for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
          const n = parseInt(k, 10);
          if (!Number.isNaN(n) && typeof val === "string") {
            const b = unb(val);
            if (b) out.set(n, b);
          }
        }
      }
      return out;
    };
    const root = unb(j["root"]);
    const myDhPriv = unb(j["myDhPriv"]);
    const myDhPub = unb(j["myDhPub"]);
    if (!root || !myDhPriv || !myDhPub) return null;
    return {
      root,
      myDhPriv,
      myDhPub,
      sendChain: unb(j["sendChain"]),
      recvChain: unb(j["recvChain"]),
      sendCounter: typeof j["sendCounter"] === "number" ? j["sendCounter"] : 0,
      recvCounter: typeof j["recvCounter"] === "number" ? j["recvCounter"] : 0,
      peerDhPub: unb(j["peerDhPub"]),
      needsRatchet: j["needsRatchet"] === true,
      skipped: readSkipped(j["skipped"]),
      prevRecvChain: unb(j["prevRecvChain"]),
      prevRecvCounter: typeof j["prevRecvCounter"] === "number" ? j["prevRecvCounter"] : 0,
      prevRecvDhPub: unb(j["prevRecvDhPub"]),
      prevSkipped: readSkipped(j["prevSkipped"]),
      x3dhSpkPub: unb(j["x3dhSpkPub"]),
      x3dhSpkId: typeof j["x3dhSpkId"] === "number" ? j["x3dhSpkId"] : 0,
      x3dhOpkId: typeof j["x3dhOpkId"] === "number" ? j["x3dhOpkId"] : 0,
      prevRoot: unb(j["prevRoot"]),
      prevMyDhPriv: unb(j["prevMyDhPriv"]),
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Storage — injected so the same code runs in the browser (localStorage)
// and in Node tests (an in-memory map).
// ---------------------------------------------------------------------------

export interface KvStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export function localStorageStore(): KvStore {
  return {
    get: (k) => {
      try {
        return localStorage.getItem(k);
      } catch {
        return null;
      }
    },
    set: (k, v) => {
      try {
        localStorage.setItem(k, v);
      } catch {
        // Storage full — keys stay in memory only for this tab.
      }
    },
    remove: (k) => {
      try {
        localStorage.removeItem(k);
      } catch {
        // ignore
      }
    },
  };
}

export function memoryStore(): KvStore {
  const m = new Map<string, string>();
  return {
    get: (k) => m.get(k) ?? null,
    set: (k, v) => {
      m.set(k, v);
    },
    remove: (k) => {
      m.delete(k);
    },
  };
}

// ---------------------------------------------------------------------------
// Server API surface the crypto needs (implemented in tabut.ts style
// below via createServerE2eeApi; tests inject a fake).
// ---------------------------------------------------------------------------

export interface PrekeyBundle {
  signed_prekey: { id: number; public_key: string };
  one_time_prekey: { id: number; public_key: string } | null;
}

export interface DeviceInfo {
  device_id: string;
  public_key: string;
  platform?: string | null;
}

export interface E2eeApi {
  /** GET /devices/:id/prekeys — consumes one OPK. Null on 404. */
  fetchDeviceBundle(deviceId: string): Promise<PrekeyBundle | null>;
  /** POST /devices/:id/prekeys — signed replaces the set, OPK-only adds. */
  uploadDevicePrekeys(
    deviceId: string,
    signed: { id: number; public_key: string } | null,
    oneTime: { id: number; public_key: string }[],
  ): Promise<{ onetime_count: number }>;
  /** GET /users/:username/devices — approved devices only. */
  listUserDevices(username: string): Promise<DeviceInfo[]>;
  /** GET /keys/:username — legacy identity key (for e2ee1 only). */
  fetchIdentityKey(username: string): Promise<string | null>;
  /** GET /prekeys/:username — legacy X3DH bundle. Null on 404. */
  fetchLegacyBundle(username: string): Promise<PrekeyBundle | null>;
}

export class E2eeError extends Error {}

// ---------------------------------------------------------------------------
// The client — one instance per logged-in browser session.
// States are keyed per (peer username, device id), exactly as
// MULTIDEVICE.md §0 requires: the same machinery as the phone, keyed
// per (peer, device) instead of per peer alone.
// ---------------------------------------------------------------------------

const IDENTITY_KEY = "tabut.e2ee.identity.v1";
const PREKEYS_KEY = "tabut.e2ee.prekeys.v1";
const DEVICE_KEY = "tabut.e2ee.device.v1";
const TOPUP_AT_KEY = "tabut.e2ee.prekeyTopupAt.v1";
const CHECK_AT_KEY = "tabut.e2ee.prekeyCheckAt.v1";
const RATCHET_PREFIX = "tabut.e2ee.ratchet.v1.";
const PEER_DEVICES_PREFIX = "tabut.e2ee.peerDevices.v1.";
const LAST_DEVICE_PREFIX = "tabut.e2ee.lastDevice.v1.";

const MAX_SKIPPED = 100;
const OPK_BATCH = 50;
const OPK_TOPUP_BATCH = 20;
const PEER_CACHE_MS = 24 * 60 * 60 * 1000;
const PREKEY_CHECK_MS = 60 * 60 * 1000;
const PREKEY_TOPUP_MS = 24 * 60 * 60 * 1000;

interface PrekeyStore {
  spkId: number;
  spkSeed: string; // std b64, 32 bytes
  nextOpkId: number;
  opks: Record<string, string>; // id -> std b64 seed
}

interface DeviceRecord {
  device_id: string;
  approved: boolean;
}

export class E2eeClient {
  private store: KvStore;
  private api: E2eeApi;
  private myUsername: () => string | null;
  private states = new Map<string, RatchetState>();
  private ownPriv: Uint8Array | null = null;
  private ownPub: Uint8Array | null = null;
  private prekeys: PrekeyStore | null = null;
  private prekeysLoaded = false;
  private locks = new Map<string, Promise<unknown>>();

  constructor(opts: { store: KvStore; api: E2eeApi; myUsername: () => string | null }) {
    this.store = opts.store;
    this.api = opts.api;
    this.myUsername = opts.myUsername;
  }

  // ---- per-peer lock (mirrors Kotlin withPeerLock) -----------------------
  private async withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const cur = new Promise<void>((res) => {
      release = res;
    });
    this.locks.set(key, prev.then(() => cur));
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.locks.get(key) === cur) this.locks.delete(key);
    }
  }

  // ---- identity ------------------------------------------------------------
  async ensureIdentity(): Promise<{ priv: Uint8Array; pub: Uint8Array }> {
    if (this.ownPriv && this.ownPub) return { priv: this.ownPriv, pub: this.ownPub };
    const stored = this.store.get(IDENTITY_KEY);
    let priv: Uint8Array | null = null;
    if (stored) {
      try {
        const b = b64Decode(stored);
        if (b.length === 32) priv = b;
      } catch {
        priv = null;
      }
    }
    if (!priv) {
      priv = randomBytes(32);
      this.store.set(IDENTITY_KEY, b64Encode(priv));
    }
    this.ownPriv = priv;
    this.ownPub = publicFromPrivate(priv);
    return { priv, pub: this.ownPub };
  }

  get identityPublicB64(): string | null {
    return this.ownPub ? b64Encode(this.ownPub) : null;
  }

  // ---- device record -------------------------------------------------------
  getDeviceRecord(): DeviceRecord | null {
    const raw = this.store.get(DEVICE_KEY);
    if (!raw) return null;
    try {
      const j = JSON.parse(raw) as DeviceRecord;
      if (typeof j.device_id === "string" && j.device_id) return j;
      return null;
    } catch {
      return null;
    }
  }

  setDeviceRecord(rec: DeviceRecord): void {
    this.store.set(DEVICE_KEY, JSON.stringify(rec));
  }

  clearDeviceRecord(): void {
    this.store.remove(DEVICE_KEY);
  }

  generateDeviceId(): string {
    return randomLinkCode(32);
  }

  /** Forget this browser's device identity entirely (identity,
   * prekeys, device record, ratchet states). Used when the
   * stored device_id turns out to belong to another account —
   * a fresh identity is the only honest way forward. */
  resetLocalIdentity(): void {
    this.store.remove(IDENTITY_KEY);
    this.store.remove(PREKEYS_KEY);
    this.store.remove(DEVICE_KEY);
    this.store.remove(TOPUP_AT_KEY);
    this.store.remove(CHECK_AT_KEY);
    this.ownPriv = null;
    this.ownPub = null;
    this.prekeys = null;
    this.prekeysLoaded = false;
    this.states.clear();
  }

  /** Prepare the landing-page QR link: make sure this browser
   * has an identity + a device id to offer the phone. The
   * device record is stored unapproved; the home page's
   * linkDevice() finds it already approved after a QR login. */
  async prepareQrLink(): Promise<{ deviceId: string; publicKeyB64: string }> {
    const { pub } = await this.ensureIdentity();
    let rec = this.getDeviceRecord();
    if (!rec) {
      rec = { device_id: this.generateDeviceId(), approved: false };
      this.setDeviceRecord(rec);
    }
    return { deviceId: rec.device_id, publicKeyB64: b64Encode(pub) };
  }

  // ---- prekeys (mirrors E2eeService.ensurePrekeys) ------------------------
  private loadPrekeys(): PrekeyStore | null {
    if (this.prekeysLoaded) return this.prekeys;
    this.prekeysLoaded = true;
    const raw = this.store.get(PREKEYS_KEY);
    if (!raw) return null;
    try {
      const j = JSON.parse(raw) as PrekeyStore;
      if (typeof j.spkId === "number" && typeof j.spkSeed === "string" && j.opks) {
        this.prekeys = j;
        return j;
      }
    } catch {
      // corrupted — regenerated below
    }
    return null;
  }

  private savePrekeys(p: PrekeyStore): void {
    this.prekeys = p;
    this.store.set(PREKEYS_KEY, JSON.stringify(p));
  }

  /**
   * First upload: signed prekey id 1 + 50 one-time prekeys, exactly like
   * the phone. Later: the server has no "my device OPK count" endpoint
   * (GET /devices/:id/prekeys would BURN one), so top-up is time-based:
   * 20 fresh OPKs at most once a day, plus a top-up after one of our
   * OPKs is consumed (throttled to 10 minutes, like the phone).
   */
  async ensurePrekeys(deviceId: string, force = false): Promise<void> {
    await this.ensureIdentity();
    const now = Date.now();
    const lastCheck = parseInt(this.store.get(CHECK_AT_KEY) ?? "0", 10) || 0;
    if (!force && now - lastCheck < PREKEY_CHECK_MS) return;
    this.store.set(CHECK_AT_KEY, String(now));
    let p = this.loadPrekeys();
    if (!p) {
      const spkSeed = randomBytes(32);
      const opks: Record<string, string> = {};
      const uploads: { id: number; public_key: string }[] = [];
      for (let id = 1; id <= OPK_BATCH; id++) {
        const seed = randomBytes(32);
        opks[String(id)] = b64Encode(seed);
        uploads.push({ id, public_key: b64Encode(publicFromPrivate(seed)) });
      }
      p = { spkId: 1, spkSeed: b64Encode(spkSeed), nextOpkId: OPK_BATCH + 1, opks };
      this.savePrekeys(p);
      await this.api.uploadDevicePrekeys(deviceId, { id: 1, public_key: b64Encode(publicFromPrivate(spkSeed)) }, uploads);
      this.store.set(TOPUP_AT_KEY, String(now));
      return;
    }
    const lastTopup = parseInt(this.store.get(TOPUP_AT_KEY) ?? "0", 10) || 0;
    if (now - lastTopup < PREKEY_TOPUP_MS) return;
    const uploads: { id: number; public_key: string }[] = [];
    for (let i = 0; i < OPK_TOPUP_BATCH; i++) {
      const id = p.nextOpkId++;
      const seed = randomBytes(32);
      p.opks[String(id)] = b64Encode(seed);
      uploads.push({ id, public_key: b64Encode(publicFromPrivate(seed)) });
    }
    this.savePrekeys(p);
    await this.api.uploadDevicePrekeys(deviceId, null, uploads);
    this.store.set(TOPUP_AT_KEY, String(now));
  }

  private async consumeOwnOneTimePrekey(opkId: number, deviceId: string): Promise<void> {
    const p = this.loadPrekeys();
    if (!p || !p.opks[String(opkId)]) return;
    delete p.opks[String(opkId)];
    this.savePrekeys(p);
    const now = Date.now();
    const lastTopup = parseInt(this.store.get(TOPUP_AT_KEY) ?? "0", 10) || 0;
    if (now - lastTopup >= 10 * 60 * 1000) {
      this.store.set(TOPUP_AT_KEY, String(now));
      await this.ensurePrekeys(deviceId, true).catch(() => undefined);
    }
  }

  // ---- peer device directory (cached 24h, like Kotlin peer keys) ---------
  async peerDevices(username: string, force = false): Promise<DeviceInfo[]> {
    const peer = username.toLowerCase();
    const key = PEER_DEVICES_PREFIX + peer;
    if (!force) {
      const raw = this.store.get(key);
      if (raw) {
        try {
          const j = JSON.parse(raw) as { at: number; devices: DeviceInfo[] };
          if (Date.now() - j.at < PEER_CACHE_MS && Array.isArray(j.devices)) return j.devices;
        } catch {
          // fall through to fetch
        }
      }
    }
    const devices = await this.api.listUserDevices(peer).catch(() => [] as DeviceInfo[]);
    this.store.set(key, JSON.stringify({ at: Date.now(), devices }));
    return devices;
  }

  private lastDeviceFor(peer: string): string | null {
    return this.store.get(LAST_DEVICE_PREFIX + peer.toLowerCase());
  }

  private setLastDeviceFor(peer: string, deviceId: string): void {
    this.store.set(LAST_DEVICE_PREFIX + peer.toLowerCase(), deviceId);
  }

  // ---- ratchet state store -------------------------------------------------
  private stateKey(peer: string, deviceId: string): string {
    return `${peer.toLowerCase()}:${deviceId}`;
  }

  private loadState(peer: string, deviceId: string): RatchetState | null {
    const key = this.stateKey(peer, deviceId);
    const cached = this.states.get(key);
    if (cached) return cached;
    const raw = this.store.get(RATCHET_PREFIX + key);
    if (!raw) return null;
    const s = stateFromJson(raw);
    if (s) this.states.set(key, s);
    return s;
  }

  private saveState(peer: string, deviceId: string, s: RatchetState): void {
    const key = this.stateKey(peer, deviceId);
    this.states.set(key, s);
    this.store.set(RATCHET_PREFIX + key, stateToJson(s));
  }

  hasEstablishedSession(peer: string, deviceId: string): boolean {
    const s = this.loadState(peer, deviceId);
    return s?.recvChain != null;
  }

  resetPeerRatchet(peer: string, deviceId: string): void {
    const key = this.stateKey(peer, deviceId);
    this.states.delete(key);
    this.store.remove(RATCHET_PREFIX + key);
  }

  // ---- shared/static key ---------------------------------------------------
  private async staticKey(peerIdentityPub: Uint8Array): Promise<Uint8Array> {
    const { priv } = await this.ensureIdentity();
    const shared = x25519Dh(priv, peerIdentityPub);
    return hkdf(shared, null, utf8("tabut-e2ee-v1"), 32);
  }

  // ---- X3DH -----------------------------------------------------------------
  private async tryX3dhInit(
    peerIdentityPub: Uint8Array,
    deviceId: string,
    peerUsername = "",
  ): Promise<{ root: Uint8Array; priv: Uint8Array; pub: Uint8Array; spkPub: Uint8Array; spkId: number; opkId: number } | null> {
    const bundle =
      deviceId === "" ? await this.api.fetchLegacyBundle(peerUsername) : await this.api.fetchDeviceBundle(deviceId);
    if (!bundle) return null;
    try {
      const { priv: ownPriv } = await this.ensureIdentity();
      const spkPub = b64Decode(bundle.signed_prekey.public_key);
      if (spkPub.length !== 32) return null;
      const ekPriv = randomBytes(32);
      const ekPub = publicFromPrivate(ekPriv);
      const parts: Uint8Array[] = [
        x25519Dh(ownPriv, spkPub),
        x25519Dh(ekPriv, peerIdentityPub),
        x25519Dh(ekPriv, spkPub),
      ];
      let opkId = 0;
      if (bundle.one_time_prekey) {
        const opkPub = b64Decode(bundle.one_time_prekey.public_key);
        if (opkPub.length !== 32) return null;
        parts.push(x25519Dh(ekPriv, opkPub));
        opkId = bundle.one_time_prekey.id;
      }
      const sk = await hkdf(concat(...parts), null, utf8("tabut-x3dh-v1"), 32);
      const root = await hkdf(sk, null, utf8("tabut-ratchet-root-v2"), 32);
      return { root, priv: ekPriv, pub: ekPub, spkPub, spkId: bundle.signed_prekey.id, opkId };
    } catch {
      return null;
    }
  }

  private async x3dhReceiverSecret(
    senderIdentity: Uint8Array,
    senderDh: Uint8Array,
    spkId: number,
    opkId: number,
  ): Promise<{ sk: Uint8Array; dh3: Uint8Array }> {
    const p = this.loadPrekeys();
    if (!p) throw new E2eeError("x3dh: no signed prekey");
    if (p.spkId !== spkId) throw new E2eeError("x3dh: unknown signed prekey");
    const spkPriv = b64Decode(p.spkSeed);
    const { priv: ownPriv } = await this.ensureIdentity();
    const dh1 = x25519Dh(spkPriv, senderIdentity);
    const dh2 = x25519Dh(ownPriv, senderDh);
    const dh3 = x25519Dh(spkPriv, senderDh);
    const parts: Uint8Array[] = [dh1, dh2, dh3];
    if (opkId !== 0) {
      const seedB64 = p.opks[String(opkId)];
      if (!seedB64) throw new E2eeError("x3dh: one-time prekey already used");
      parts.push(x25519Dh(b64Decode(seedB64), senderDh));
    }
    const sk = await hkdf(concat(...parts), null, utf8("tabut-x3dh-v1"), 32);
    return { sk, dh3 };
  }

  // ---- ratchet steps (mirrors Kotlin ratchetState / ratchetSendStep) ------
  private async ratchetStateForSend(
    peer: string,
    deviceId: string,
    staticKey: Uint8Array,
    peerIdentityPub: Uint8Array,
  ): Promise<RatchetState> {
    const existing = this.loadState(peer, deviceId);
    if (existing) {
      const unestablished =
        existing.sendChain === null &&
        existing.recvChain === null &&
        existing.peerDhPub === null &&
        existing.x3dhSpkPub === null;
      if (unestablished) {
        const x3dh = await this.tryX3dhInit(peerIdentityPub, deviceId, peer);
        if (x3dh) {
          existing.root = x3dh.root;
          existing.myDhPriv = x3dh.priv;
          existing.myDhPub = x3dh.pub;
          existing.x3dhSpkPub = x3dh.spkPub;
          existing.x3dhSpkId = x3dh.spkId;
          existing.x3dhOpkId = x3dh.opkId;
        }
      }
      return existing;
    }
    const x3dh = await this.tryX3dhInit(peerIdentityPub, deviceId, peer);
    let created: RatchetState;
    if (x3dh) {
      created = newRatchetState(x3dh.root, x3dh.priv, x3dh.pub);
      created.x3dhSpkPub = x3dh.spkPub;
      created.x3dhSpkId = x3dh.spkId;
      created.x3dhOpkId = x3dh.opkId;
    } else {
      const root = await hkdf(staticKey, null, utf8("tabut-ratchet-root-v2"), 32);
      const dhPriv = randomBytes(32);
      created = newRatchetState(root, dhPriv, publicFromPrivate(dhPriv));
    }
    this.saveState(peer, deviceId, created);
    return created;
  }

  private async kdfRoot(oldRoot: Uint8Array, dh: Uint8Array): Promise<{ root: Uint8Array; chain: Uint8Array }> {
    const out = await hkdf(dh, oldRoot, utf8("tabut-ratchet-v2"), 64);
    return { root: out.slice(0, 32), chain: out.slice(32, 64) };
  }

  private async chainStep(chain: Uint8Array): Promise<{ messageKey: Uint8Array; nextChain: Uint8Array }> {
    const messageKey = await hmacSha256(chain, new Uint8Array([1]));
    const nextChain = await hmacSha256(chain, new Uint8Array([2]));
    return { messageKey, nextChain };
  }

  private async ratchetSendStep(
    state: RatchetState,
    peerStaticPub: Uint8Array,
  ): Promise<{ key: Uint8Array; counter: number; spkId: number; opkId: number }> {
    let spkId = 0;
    let opkId = 0;
    if (state.needsRatchet || state.sendChain === null) {
      if (state.x3dhSpkPub !== null) {
        const shared = x25519Dh(state.myDhPriv, state.x3dhSpkPub);
        const pair = await this.kdfRoot(state.root, shared);
        state.root = pair.root;
        state.sendChain = pair.chain;
        state.sendCounter = 0;
        state.needsRatchet = false;
        spkId = state.x3dhSpkId;
        opkId = state.x3dhOpkId;
        state.x3dhSpkPub = null;
        state.x3dhSpkId = 0;
        state.x3dhOpkId = 0;
      } else {
        const partner = state.peerDhPub ?? peerStaticPub;
        const fresh = randomBytes(32);
        const shared = x25519Dh(fresh, partner);
        const pair = await this.kdfRoot(state.root, shared);
        state.prevRoot = state.root;
        state.prevMyDhPriv = state.myDhPriv;
        state.root = pair.root;
        state.sendChain = pair.chain;
        state.sendCounter = 0;
        state.needsRatchet = false;
        state.myDhPriv = fresh;
        state.myDhPub = publicFromPrivate(fresh);
      }
    }
    const step = await this.chainStep(state.sendChain!);
    state.sendChain = step.nextChain;
    const counter = state.sendCounter++;
    return { key: step.messageKey, counter, spkId, opkId };
  }

  // ---- encrypt (mirrors E2eeService.encryptFor, per device) ---------------
  /**
   * Encrypt one plaintext for ONE device of `peer`. Returns the wire
   * string (e2ee3./e2ee2.) to put in the envelope's text field.
   * Throws E2eeError when the device has no prekey bundle (404).
   */
  async encryptFor(peerUsername: string, deviceId: string, peerIdentityPubB64: string, plaintext: string): Promise<string> {
    if (!plaintext) throw new E2eeError("e2ee: empty plaintext");
    const peer = peerUsername.toLowerCase();
    const peerPub = b64Decode(peerIdentityPubB64);
    if (peerPub.length !== 32) throw new E2eeError("e2ee: bad peer identity key");
    const staticKey = await this.staticKey(peerPub);
    return this.withLock(this.stateKey(peer, deviceId), async () => {
      const state = await this.ratchetStateForSend(peer, deviceId, staticKey, peerPub);
      const step = await this.ratchetSendStep(state, peerPub);
      const box = await aesGcmEncrypt(step.key, utf8(plaintext));
      this.saveState(peer, deviceId, state);
      return packWire(box, state.myDhPub, step.counter, step.spkId, step.opkId);
    });
  }

  /** Encrypt with recovery (mirrors encryptForWithRecovery): refresh the
   * peer directory once, then drop the ratchet state and start fresh. */
  async encryptForWithRecovery(
    peerUsername: string,
    deviceId: string,
    plaintext: string,
  ): Promise<string> {
    const devices = await this.peerDevices(peerUsername, true);
    const dev = devices.find((d) => d.device_id === deviceId);
    if (!dev) throw new E2eeError("e2ee: device not listed for peer");
    try {
      return await this.encryptFor(peerUsername, deviceId, dev.public_key, plaintext);
    } catch {
      this.resetPeerRatchet(peerUsername, deviceId);
      const fresh = await this.peerDevices(peerUsername, true);
      const dev2 = fresh.find((d) => d.device_id === deviceId);
      if (!dev2) throw new E2eeError("e2ee: device not listed for peer");
      return this.encryptFor(peerUsername, deviceId, dev2.public_key, plaintext);
    }
  }

  // ---- decrypt --------------------------------------------------------------
  /**
   * Decrypt a wire string from `sender`. The server's frames carry no
   * sender device id, so every approved device identity of the sender
   * is tried (the last one that worked goes first) and only the
   * attempt that passes the AES-GCM check is committed — the same
   * transactional pattern Kotlin uses.
   * Returns the plaintext and which device sent it.
   */
  async decryptFrom(senderUsername: string, wire: string): Promise<{ text: string; deviceId: string | null }> {
    const peer = senderUsername.toLowerCase();
    if (!peer) throw new E2eeError("e2ee: no sender");
    await this.ensureIdentity();
    if (wire.startsWith("e2ee1.")) return this.decryptV1(peer, wire);
    const parsed = parseWire(wire);
    const devices = await this.peerDevices(peer);
    const last = this.lastDeviceFor(peer);
    const ordered = [...devices].sort((a, b) => {
      if (a.device_id === last) return -1;
      if (b.device_id === last) return 1;
      return 0;
    });
    // States we already have for this sender go first — a continuation
    // (e2ee2) message is read on its existing state without any X3DH.
    const knownIds = new Set<string>();
    for (const key of this.states.keys()) {
      if (key.startsWith(peer + ":")) knownIds.add(key.slice(peer.length + 1));
    }
    const candidates: { deviceId: string; identityPub: Uint8Array }[] = [];
    for (const d of ordered) {
      try {
        const pub = b64Decode(d.public_key);
        if (pub.length === 32) candidates.push({ deviceId: d.device_id, identityPub: pub });
      } catch {
        // skip malformed directory entries
      }
    }
    // Legacy-session candidate (v1.3.0): continuations of a
    // legacy session WE initiated (group entries) are read on
    // the (peer, "") state. Only when that state exists — a
    // fresh legacy trial would adopt a parallel session and
    // bypass the simultaneous-initiation election.
    const legacyKey = this.loadState(peer, "")
      ? await this.api.fetchIdentityKey(peer).catch(() => null)
      : null;
    if (legacyKey) {
      try {
        const pub = b64Decode(legacyKey);
        if (pub.length === 32) candidates.push({ deviceId: "", identityPub: pub });
      } catch {
        // skip malformed directory entries
      }
    }
    candidates.sort((a, b) => {
      const aKnown = knownIds.has(a.deviceId) ? 0 : 1;
      const bKnown = knownIds.has(b.deviceId) ? 0 : 1;
      return aKnown - bKnown;
    });
    let lastErr: unknown = null;
    for (const c of candidates) {
      try {
        const text = await this.decryptRatchet(peer, c.deviceId, c.identityPub, parsed);
        this.setLastDeviceFor(peer, c.deviceId);
        return { text, deviceId: c.deviceId };
      } catch (e) {
        lastErr = e;
      }
    }
    // One retry with a fresh directory (the sender may have linked a
    // new device since we cached the list).
    const fresh = await this.peerDevices(peer, true);
    for (const d of fresh) {
      if (candidates.some((c) => c.deviceId === d.device_id)) continue;
      try {
        const pub = b64Decode(d.public_key);
        if (pub.length !== 32) continue;
        const text = await this.decryptRatchet(peer, d.device_id, pub, parsed);
        this.setLastDeviceFor(peer, d.device_id);
        return { text, deviceId: d.device_id };
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr instanceof Error ? lastErr : new E2eeError("e2ee: could not decrypt");
  }

  /** e2ee1 — static-key envelope (legacy v1). Key = HKDF(X25519(own,
   * sender identity), "tabut-e2ee-v1"). The sender identity is tried
   * across the sender's devices, then the legacy /keys identity. */
  private async decryptV1(peer: string, wire: string): Promise<{ text: string; deviceId: string | null }> {
    const parts = wire.slice("e2ee1.".length).split(".");
    if (parts.length !== 3) throw new E2eeError("e2ee1: bad envelope");
    const nonce = b64urlDecode(parts[0]);
    const ct = b64urlDecode(parts[1]);
    const tag = b64urlDecode(parts[2]);
    const devices = await this.peerDevices(peer);
    const candidates: Uint8Array[] = [];
    for (const d of devices) {
      try {
        const pub = b64Decode(d.public_key);
        if (pub.length === 32) candidates.push(pub);
      } catch {
        // skip
      }
    }
    const legacy = await this.api.fetchIdentityKey(peer).catch(() => null);
    if (legacy) {
      try {
        const pub = b64Decode(legacy);
        if (pub.length === 32) candidates.push(pub);
      } catch {
        // skip
      }
    }
    for (const pub of candidates) {
      try {
        const key = await this.staticKey(pub);
        const clear = await aesGcmDecrypt(key, nonce, ct, tag);
        return { text: new TextDecoder().decode(clear), deviceId: null };
      } catch {
        // try the next identity
      }
    }
    throw new E2eeError("e2ee1: could not decrypt");
  }

  private async decryptRatchet(
    peer: string,
    deviceId: string,
    peerIdentityPub: Uint8Array,
    parsed: ParsedWire,
  ): Promise<string> {
    const staticKey = await this.staticKey(peerIdentityPub);
    let x3dhRoot: Uint8Array | null = null;
    let x3dhDh3: Uint8Array | null = null;
    if (parsed.isV3) {
      const r = await this.x3dhReceiverSecret(peerIdentityPub, parsed.senderDh, parsed.spkId, parsed.opkId);
      x3dhRoot = await hkdf(r.sk, null, utf8("tabut-ratchet-root-v2"), 32);
      x3dhDh3 = r.dh3;
    }
    return this.withLock(this.stateKey(peer, deviceId), async () => {
      const { priv: ownPriv, pub: ownPub } = await this.ensureIdentity();
      const committed = this.loadState(peer, deviceId);
      // Simultaneous X3DH initiation: both sides sent a first message
      // before receiving the other's. The lexicographically smaller
      // username is the initiator; the loser abandons its own
      // initiation and adopts the winner's session.
      if (parsed.isV3 && committed) {
        const ownInitUnacked =
          committed.sendChain !== null && committed.recvChain === null && committed.peerDhPub === null;
        if (ownInitUnacked) {
          const me = (this.myUsername() ?? "").toLowerCase();
          if (me) {
            if (me < peer) throw new E2eeError("e2ee: simultaneous initiation — this side is the initiator, peer must resend");
            const adopted = newRatchetState(
              await hkdf(staticKey, null, utf8("tabut-ratchet-root-v2"), 32),
              ownPriv,
              ownPub,
            );
            const clear = await this.attemptRatchetDecrypt(adopted, parsed, x3dhRoot, x3dhDh3, ownPriv);
            this.saveState(peer, deviceId, adopted);
            if (parsed.opkId !== 0) await this.consumeOwnOneTimePrekey(parsed.opkId, await this.requireDeviceId());
            return clear;
          }
        }
      }
      const base = committed ?? newRatchetState(
        await hkdf(staticKey, null, utf8("tabut-ratchet-root-v2"), 32),
        ownPriv,
        ownPub,
      );
      const working = cloneState(base);
      try {
        const clear = await this.attemptRatchetDecrypt(working, parsed, x3dhRoot, x3dhDh3, ownPriv);
        this.saveState(peer, deviceId, working);
        if (parsed.isV3 && parsed.opkId !== 0) await this.consumeOwnOneTimePrekey(parsed.opkId, await this.requireDeviceId());
        return clear;
      } catch (e) {
        // The saved session cannot read this message: try a fresh
        // session derived from the static key (the sender restarted
        // theirs). Committed only if it actually decrypts.
        const fresh = newRatchetState(
          await hkdf(staticKey, null, utf8("tabut-ratchet-root-v2"), 32),
          ownPriv,
          ownPub,
        );
        const clear = await this.attemptRatchetDecrypt(fresh, parsed, x3dhRoot, x3dhDh3, ownPriv);
        this.saveState(peer, deviceId, fresh);
        if (parsed.isV3 && parsed.opkId !== 0) await this.consumeOwnOneTimePrekey(parsed.opkId, await this.requireDeviceId());
        return clear;
      }
    });
  }

  /**
   * One decrypt attempt against `state`, mutating it as the ratchet
   * advances. Throws without any commit when the message cannot be
   * read; the caller decides whether the mutated state is saved.
   * Mirrors Kotlin attemptRatchetDecrypt exactly, including the
   * prev-root retry for simultaneous ratchets.
   */
  private async attemptRatchetDecrypt(
    state: RatchetState,
    parsed: ParsedWire,
    x3dhRoot: Uint8Array | null,
    x3dhDh3: Uint8Array | null,
    ownPriv: Uint8Array,
  ): Promise<string> {
    const senderDh = parsed.senderDh;
    const counter = parsed.counter;
    let chain = state.recvChain;
    let chainCounter = state.recvCounter;
    let skipped = state.skipped;
    let isPrev = false;
    let canRetryPrev = false;
    if (bytesEqual(state.peerDhPub, senderDh)) {
      // Same receiving chain — nothing to derive.
    } else if (bytesEqual(state.prevRecvDhPub, senderDh)) {
      chain = state.prevRecvChain;
      chainCounter = state.prevRecvCounter;
      skipped = state.prevSkipped;
      isPrev = true;
    } else {
      if (state.recvChain !== null) {
        state.prevRecvChain = state.recvChain;
        state.prevRecvCounter = state.recvCounter;
        state.prevRecvDhPub = state.peerDhPub;
        state.prevSkipped = state.skipped;
      }
      let pair: { root: Uint8Array; chain: Uint8Array };
      if (parsed.isV3 && x3dhRoot !== null && x3dhDh3 !== null) {
        pair = await this.kdfRoot(x3dhRoot, x3dhDh3);
      } else {
        const priv = state.sendChain === null ? ownPriv : state.myDhPriv;
        pair = await this.kdfRoot(state.root, x25519Dh(priv, senderDh));
      }
      state.root = pair.root;
      state.recvChain = pair.chain;
      state.recvCounter = 0;
      state.skipped = new Map();
      state.peerDhPub = senderDh;
      state.needsRatchet = true;
      chain = state.recvChain;
      chainCounter = 0;
      skipped = state.skipped;
      canRetryPrev =
        !(parsed.isV3 && x3dhRoot !== null && x3dhDh3 !== null) &&
        state.prevRoot !== null &&
        state.prevMyDhPriv !== null;
    }

    const walkAndDecrypt = async (): Promise<string> => {
      const activeChain = chain;
      if (!activeChain) throw new E2eeError("e2ee: no receiving chain");
      let messageKey: Uint8Array;
      if (counter < chainCounter) {
        const k = skipped.get(counter);
        if (!k) throw new E2eeError("e2ee: key already used");
        skipped.delete(counter);
        messageKey = k;
      } else {
        let working = activeChain;
        let workingCounter = chainCounter;
        while (workingCounter < counter) {
          if (skipped.size >= MAX_SKIPPED) throw new E2eeError("e2ee: too many skipped messages");
          const step = await this.chainStep(working);
          skipped.set(workingCounter, step.messageKey);
          working = step.nextChain;
          workingCounter++;
        }
        const step = await this.chainStep(working);
        messageKey = step.messageKey;
        if (isPrev) {
          state.prevRecvChain = step.nextChain;
          state.prevRecvCounter = counter + 1;
        } else {
          state.recvChain = step.nextChain;
          state.recvCounter = counter + 1;
        }
      }
      const clear = await aesGcmDecrypt(messageKey, parsed.nonce, parsed.ciphertext, parsed.tag);
      return new TextDecoder().decode(clear);
    };

    try {
      return await walkAndDecrypt();
    } catch (e) {
      if (!canRetryPrev) throw e;
      // Simultaneous ratchet: the peer derived this chain against my
      // previous public key and the root from before my last send
      // step. Derive from that pair instead.
      const pair = await this.kdfRoot(state.prevRoot!, x25519Dh(state.prevMyDhPriv!, senderDh));
      state.root = pair.root;
      state.recvChain = pair.chain;
      state.recvCounter = 0;
      state.skipped = new Map();
      state.peerDhPub = senderDh;
      state.needsRatchet = true;
      chain = state.recvChain;
      chainCounter = 0;
      skipped = state.skipped;
      return walkAndDecrypt();
    }
  }

  private async requireDeviceId(): Promise<string> {
    const rec = this.getDeviceRecord();
    if (!rec) throw new E2eeError("e2ee: this browser has no linked device yet");
    return rec.device_id;
  }

  // ---- self encryption (stories / note-to-self material, like the phone) --
  async encryptForSelf(plaintext: string): Promise<string> {
    const { priv } = await this.ensureIdentity();
    const key = await hkdf(priv, null, utf8("tabut-self-v1"), 32);
    const box = await aesGcmEncrypt(key, utf8(plaintext));
    return "e2ees1." + b64urlEncode(box.nonce) + "." + b64urlEncode(box.ciphertext) + "." + b64urlEncode(box.tag);
  }

  async decryptForSelf(wire: string): Promise<string | null> {
    try {
      const parts = wire.slice("e2ees1.".length).split(".");
      if (parts.length !== 3) return null;
      const { priv } = await this.ensureIdentity();
      const key = await hkdf(priv, null, utf8("tabut-self-v1"), 32);
      const clear = await aesGcmDecrypt(key, b64urlDecode(parts[0]), b64urlDecode(parts[1]), b64urlDecode(parts[2]));
      return new TextDecoder().decode(clear);
    } catch {
      return null;
    }
  }

  // ---- group crypto (v1.3.0, mirrors E2eeService group entries) ----------
  // Wire: "e2eeg1." + b64url(JSON {member: {t?, r?, m?},
  // "member#deviceId": {...}}). The plain member entry is sealed
  // on the session the member's phone reads (their phone-device
  // session, or the legacy session when they have no devices);
  // per-device entries let each linked device read too. Old app
  // versions read the plain entry and ignore the rest.

  /** Seal for a peer's legacy identity session (peer, ""). */
  async encryptForLegacy(peerUsername: string, plaintext: string): Promise<string> {
    const peer = peerUsername.toLowerCase();
    const identity = await this.api.fetchIdentityKey(peer);
    if (!identity) throw new E2eeError(`e2ee: no legacy key for @${peer}`);
    try {
      return await this.encryptFor(peer, "", identity, plaintext);
    } catch {
      this.resetPeerRatchet(peer, "");
      return this.encryptFor(peer, "", identity, plaintext);
    }
  }

  private async sealGroupEntry(
    seal: (text: string) => Promise<string>,
    text: string,
    reply: string | undefined,
    mediaKey: string | undefined,
    required: boolean,
  ): Promise<Record<string, string> | null> {
    const entry: Record<string, string> = {};
    if (text) {
      try {
        entry.t = await seal(text);
      } catch {
        if (required) return null;
      }
    }
    if (reply) {
      try {
        entry.r = await seal(reply);
      } catch {
        // Reply quotes are best-effort, like the phone.
      }
    }
    if (mediaKey) {
      try {
        entry.m = await seal(mediaKey);
      } catch {
        if (required) return null;
      }
    }
    return Object.keys(entry).length ? entry : null;
  }

  /**
   * Build a group envelope. Fail-closed like the phone: a member
   * whose primary entry cannot be sealed blocks the whole send
   * and is named in blockedBy. Device entries are best-effort.
   * opts.self adds entries for my own phone + other devices
   * (stories, so my phone can read what my web posted).
   */
  async encryptGroup(
    members: string[],
    text: string,
    opts: { reply?: string; mediaKey?: string; self?: boolean } = {},
  ): Promise<{ cipher: string | null; blockedBy: string | null }> {
    const me = (this.myUsername() ?? "").toLowerCase();
    const expected = [...new Set(members.map((m) => m.toLowerCase()).filter((m) => m && m !== me))];
    const entries: Record<string, Record<string, string>> = {};
    for (const member of expected) {
      const devices = await this.peerDevices(member);
      const primary = devices.find((d) => d.platform === "android") ?? devices[0];
      const sealPrimary = primary
        ? (t: string) => this.encryptForWithRecovery(member, primary.device_id, t)
        : (t: string) => this.encryptForLegacy(member, t);
      const entry = await this.sealGroupEntry(sealPrimary, text, opts.reply, opts.mediaKey, true);
      if (!entry) return { cipher: null, blockedBy: member };
      entries[member] = entry;
      for (const d of devices) {
        const dEntry = await this.sealGroupEntry(
          (t) => this.encryptForWithRecovery(member, d.device_id, t),
          text,
          opts.reply,
          opts.mediaKey,
          false,
        );
        if (dEntry) entries[`${member}#${d.device_id}`] = dEntry;
      }
    }
    if (opts.self && me) {
      const mine = await this.api.listUserDevices(me).catch(() => []);
      const myDevice = await this.requireDeviceId().catch(() => "");
      const primary = mine.find((d) => d.platform === "android") ?? mine.find((d) => d.device_id !== myDevice);
      const sealSelf = primary
        ? (t: string) => this.encryptForWithRecovery(me, primary.device_id, t)
        : (t: string) => this.encryptForLegacy(me, t);
      const selfEntry = await this.sealGroupEntry(sealSelf, text, opts.reply, opts.mediaKey, false);
      if (selfEntry) entries[me] = selfEntry;
      for (const d of mine) {
        if (d.device_id === myDevice) continue;
        const dEntry = await this.sealGroupEntry(
          (t) => this.encryptForWithRecovery(me, d.device_id, t),
          text,
          opts.reply,
          opts.mediaKey,
          false,
        );
        if (dEntry) entries[`${me}#${d.device_id}`] = dEntry;
      }
    }
    if (Object.keys(entries).length === 0) return { cipher: null, blockedBy: null };
    return { cipher: "e2eeg1." + b64urlEncode(utf8(JSON.stringify(entries))), blockedBy: null };
  }

  /**
   * Open a group envelope addressed to me: my device entry
   * first, then the plain member entry. Null when no entry
   * decrypts (e.g. sealed by an old phone for the legacy slot
   * only — that copy lives on my phone).
   */
  async decryptGroup(
    senderUsername: string,
    wire: string,
  ): Promise<{ text: string; reply?: string; mediaKey?: string } | null> {
    if (!wire.startsWith("e2eeg1.")) return null;
    const me = (this.myUsername() ?? "").toLowerCase();
    if (!me) return null;
    let map: Record<string, { t?: string; r?: string; m?: string }>;
    try {
      map = JSON.parse(new TextDecoder().decode(b64urlDecode(wire.slice("e2eeg1.".length))));
    } catch {
      return null;
    }
    const myDevice = await this.requireDeviceId().catch(() => "");
    const keys = [
      ...(myDevice ? [`${me}#${myDevice}`] : []),
      me,
      ...Object.keys(map).filter((k) => k.startsWith(me + "#") && k !== `${me}#${myDevice}`),
    ];
    for (const key of keys) {
      const entry = map[key];
      if (!entry) continue;
      try {
        const out: { text: string; reply?: string; mediaKey?: string } = { text: "" };
        if (entry.t) out.text = (await this.decryptFrom(senderUsername, entry.t)).text;
        if (entry.m) out.mediaKey = (await this.decryptFrom(senderUsername, entry.m)).text;
        if (entry.r) {
          try {
            out.reply = (await this.decryptFrom(senderUsername, entry.r)).text;
          } catch {
            // Reply quote is optional.
          }
        }
        if (!entry.t && !entry.m) continue;
        return out;
      } catch {
        // Try the next entry.
      }
    }
    return null;
  }

  // ---- sync payloads ---------------------------------------------------------
  /**
   * What a sync copy carries: the recipient, the kind and the text of
   * the message the sender just sent, plus the id of the primary send
   * so the receiving device files it under that id (and never shows
   * it twice). The payload itself is encrypted per own device, so the
   * server only ever sees an opaque wire string.
   */
  static syncPayload(
    peerUsername: string,
    kind: string,
    text: string,
    syncOf: string,
    media?: { mediaId: string; mediaKind: string; material: string },
  ): string {
    const j: Record<string, unknown> = { to: peerUsername.toLowerCase(), kind, text, syncOf, ts: Date.now() };
    if (media) {
      j.media_id = media.mediaId;
      j.media_kind = media.mediaKind;
      j.material = media.material;
    }
    return JSON.stringify(j);
  }

  static parseSyncPayload(plain: string): {
    to: string;
    kind: string;
    text: string;
    syncOf: string;
    mediaId?: string;
    mediaKind?: string;
    material?: string;
  } | null {
    try {
      const j = JSON.parse(plain) as {
        to?: unknown;
        kind?: unknown;
        text?: unknown;
        syncOf?: unknown;
        media_id?: unknown;
        media_kind?: unknown;
        material?: unknown;
      };
      if (typeof j.to === "string" && typeof j.text === "string") {
        const out: {
          to: string;
          kind: string;
          text: string;
          syncOf: string;
          mediaId?: string;
          mediaKind?: string;
          material?: string;
        } = {
          to: j.to,
          kind: typeof j.kind === "string" ? j.kind : "message",
          text: j.text,
          syncOf: typeof j.syncOf === "string" ? j.syncOf : "",
        };
        if (typeof j.media_id === "string") out.mediaId = j.media_id;
        if (typeof j.media_kind === "string") out.mediaKind = j.media_kind;
        if (typeof j.material === "string") out.material = j.material;
        return out;
      }
      return null;
    } catch {
      return null;
    }
  }
}

// ---------------------------------------------------------------------------
// Server adapter — the E2eeApi over the real HTTP endpoints (devices.rs).
// ---------------------------------------------------------------------------

export function createServerE2eeApi(token: string): E2eeApi {
  return {
    async fetchDeviceBundle(deviceId: string): Promise<PrekeyBundle | null> {
      try {
        return await apiFetch<PrekeyBundle>(`/devices/${encodeURIComponent(deviceId)}/prekeys`, { token });
      } catch {
        return null;
      }
    },
    async uploadDevicePrekeys(deviceId, signed, oneTime) {
      return apiFetch<{ onetime_count: number }>(`/devices/${encodeURIComponent(deviceId)}/prekeys`, {
        method: "POST",
        token,
        body: { signed_prekey: signed ?? undefined, one_time_prekeys: oneTime },
      });
    },
    async listUserDevices(username: string): Promise<DeviceInfo[]> {
      try {
        const r = await apiFetch<{ devices: DeviceInfo[] }>(`/users/${encodeURIComponent(username)}/devices`);
        return r.devices ?? [];
      } catch {
        return [];
      }
    },
    async fetchIdentityKey(username: string): Promise<string | null> {
      try {
        const r = await apiFetch<{ public_key: string }>(`/keys/${encodeURIComponent(username)}`, { token });
        return r.public_key ?? null;
      } catch {
        return null;
      }
    },
    async fetchLegacyBundle(username: string): Promise<PrekeyBundle | null> {
      try {
        return await apiFetch<PrekeyBundle>(`/prekeys/${encodeURIComponent(username.toLowerCase())}`, { token });
      } catch {
        return null;
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Device linking — the state machine the home page drives after login.
//   none     -> no device record yet: generate id + identity, register
//   waiting  -> legacy only: registered but approved:false. Since
//               v1.4.31 this never reaches the UI — a password
//               login self-approves at once (below), so no QR
//               approval screen follows a username+password login
//   ready    -> approved: prekeys uploaded, connect /ws?device_id=...
//   gone     -> the server no longer lists our device (deleted on the
//               phone, or another browser unlinked it): start over.
// ---------------------------------------------------------------------------

export type LinkStatus = "none" | "waiting" | "ready" | "gone" | "error";

export interface LinkState {
  status: LinkStatus;
  deviceId: string | null;
  error?: string;
}

/** Register this browser as a device (or resume the stored one) and
 * report where the linking stands. Call repeatedly while waiting —
 * the second call just re-reads the server. */
export async function linkDevice(client: E2eeClient, token: string): Promise<LinkState> {
  const { priv, pub } = await client.ensureIdentity();
  void priv;
  let rec = client.getDeviceRecord();
  if (!rec) {
    const deviceId = client.generateDeviceId();
    try {
      const r = await apiFetch<{ device_id: string; approved: boolean }>(`/devices/register`, {
        method: "POST",
        token,
        body: { device_id: deviceId, name: "Tabut Web", platform: "web", public_key: b64Encode(pub) },
      });
      rec = { device_id: r.device_id, approved: r.approved === true };
      client.setDeviceRecord(rec);
    } catch (e) {
      return { status: "error", deviceId: null, error: e instanceof Error ? e.message : "Could not register this browser as a device." };
    }
  }
  // Is our device still on the server, and approved yet?
  try {
    const r = await apiFetch<{ devices: { device_id: string; approved: boolean }[] }>(`/devices`, { token });
    const devices = r.devices ?? [];
    const mine = devices.find((d) => d.device_id === rec!.device_id);
    if (!mine) {
      client.clearDeviceRecord();
      return { status: "gone", deviceId: rec.device_id };
    }
    if (!mine.approved) {
      // Username+password login goes straight to the chats
      // (v1.4.31) — no QR approval gate in between, whether or
      // not the account also has a phone. Holding the account's
      // own session token already proves ownership (the token
      // came from the password login, or from a QR link the
      // phone approved), so this browser approves itself, the
      // same way the phone self-approves as primary. The QR on
      // the landing page stays as the no-password way in.
      // (v1.4.25 self-approved only when no approved device
      // existed, which still deadlocked password logins on
      // accounts with a phone — that condition is gone.)
      try {
        await apiFetch(`/devices/${encodeURIComponent(mine.device_id)}/approve`, { method: "POST", token, body: {} });
        client.setDeviceRecord({ device_id: mine.device_id, approved: true });
        await client.ensurePrekeys(mine.device_id);
        return { status: "ready", deviceId: mine.device_id };
      } catch (e) {
        // Approval call failed (server waking/unreachable):
        // report an error so the home page retries — never a
        // QR waiting screen after a password login.
        return {
          status: "error",
          deviceId: mine.device_id,
          error: e instanceof Error ? e.message : "Could not reach the server.",
        };
      }
    }
    client.setDeviceRecord({ device_id: mine.device_id, approved: true });
    await client.ensurePrekeys(mine.device_id);
    return { status: "ready", deviceId: mine.device_id };
  } catch (e) {
    return { status: "error", deviceId: rec.device_id, error: e instanceof Error ? e.message : "Could not reach the server." };
  }
}
