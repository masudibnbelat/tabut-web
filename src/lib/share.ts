"use client";

// Screen share host (v1.4.0) — the web counterpart of the phone's
// ShareHub screen share. Same wire protocol as ShareEngine.kt:
//
//   POST /share/create {viewer_username:"*", kind:"screen",
//     password_hash} — the password is generated here (192-bit),
//     only its SHA-256 token reaches the server.
//   GET /relay/share?token=… — first frame
//     {"type":"host","room_id":…,"password_hash":…}.
//   Binary frames: [kind u8: 1=video, 2=audio][seq u32 BE]
//     [nonce 12][AES-256-GCM ciphertext+tag], AAD "room|kind|seq".
//     Video payload is JPEG, audio is PCM16LE 16 kHz mono.
//   Media key: HKDF-SHA256(password, salt = room id,
//     info = "tabut-relay-v1") — derived locally, never sent.
//
// The share link is <server>/share/<room>#<password>; the server
// viewer page and the phone app both open it. Camera share is
// intentionally not part of the web client.

import { useCallback, useEffect, useRef, useState } from "react";
import { API_URL, ApiError, apiFetch } from "@/lib/tabut";

export interface ShareStatus {
  phase: "idle" | "starting" | "live" | "error";
  link: string;
  viewers: number;
  appViewers: number;
  webViewers: number;
  viewerName: string;
  viewerVideo: boolean;
  viewerMic: boolean;
  micOn: boolean;
  speakerOn: boolean;
  error: string;
}

const IDLE: ShareStatus = {
  phase: "idle",
  link: "",
  viewers: 0,
  appViewers: 0,
  webViewers: 0,
  viewerName: "",
  viewerVideo: false,
  viewerMic: false,
  micOn: true,
  speakerOn: true,
  error: "",
};

function relayUrl(token: string): string {
  const base = API_URL.replace(/^http:/, "ws:").replace(/^https:/, "wss:");
  return `${base}/relay/share?token=${encodeURIComponent(token)}`;
}

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function deriveKey(roomId: string, password: string): Promise<CryptoKey> {
  const ikm = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "HKDF", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new TextEncoder().encode(roomId),
      info: new TextEncoder().encode("tabut-relay-v1"),
    },
    ikm,
    256,
  );
  return crypto.subtle.importKey("raw", bits, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

interface Tier {
  intervalMs: number;
  quality: number;
  maxWidth: number;
}

// Same three quality tiers as the phone's RelayCaptureService.
const TIERS: Tier[] = [
  { intervalMs: 240, quality: 0.42, maxWidth: 800 },
  { intervalMs: 150, quality: 0.55, maxWidth: 1050 },
  { intervalMs: 110, quality: 0.68, maxWidth: 1280 },
];

// Voice was too quiet in headphones both ways (v1.4.44):
// boost what we play and what we send. Speaker off is
// still gain 0; mic samples clamp at conversion, so the
// send boost cannot overflow the PCM16 wire format.
const SPEAKER_GAIN = 1.6;
const MIC_GAIN = 1.8;

// Screen Wake Lock (v1.4.45): the display must not sleep
// while a share is live. Minimal structural types — the
// API is not in every TS DOM lib, and unsupported browsers
// (or a denied request) simply no-op.
interface WakeLockSentinelLike {
  released: boolean;
  release(): Promise<void>;
  addEventListener(type: "release", listener: () => void): void;
}

interface WakeLockLike {
  request(type: "screen"): Promise<WakeLockSentinelLike>;
}

export function useShareHost(token: string) {
  const [status, setStatus] = useState<ShareStatus>(IDLE);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [viewerFrame, setViewerFrame] = useState("");

  const wsRef = useRef<WebSocket | null>(null);
  const roomRef = useRef("");
  const passwordRef = useRef("");
  const passwordHashRef = useRef("");
  const keyRef = useRef<CryptoKey | null>(null);
  const liveRef = useRef(false);
  const videoSeqRef = useRef(0);
  const audioSeqRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micOnRef = useRef(true);
  const speakerOnRef = useRef(true);
  const playGainRef = useRef<GainNode | null>(null);
  const encodingRef = useRef(false);
  const viewerVideoRef = useRef(false);
  const captureTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectDelayRef = useRef(1000);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const playCtxRef = useRef<AudioContext | null>(null);
  const playNextRef = useRef(0);
  const tierRef = useRef(1);
  const windowSentRef = useRef(0);
  const windowDroppedRef = useRef(0);
  const goodWindowsRef = useRef(0);
  const windowStartRef = useRef(0);
  const viewerFrameRef = useRef("");
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const wakeLockRequestingRef = useRef(false);

  const patch = useCallback((p: Partial<ShareStatus>) => {
    setStatus((prev) => ({ ...prev, ...p }));
  }, []);

  // Keep the screen awake while the share is live. The
  // browser auto-releases the lock when the tab is hidden,
  // so visibilitychange re-acquires it on return (below).
  // Every failure path is silent: no wake lock must never
  // break the share itself.
  const acquireWakeLock = useCallback(async () => {
    if (!liveRef.current || wakeLockRequestingRef.current) return;
    if (wakeLockRef.current && !wakeLockRef.current.released) return;
    if (typeof document === "undefined" || document.visibilityState !== "visible") return;
    const wakeLock = (navigator as Navigator & { wakeLock?: WakeLockLike }).wakeLock;
    if (!wakeLock) return;
    wakeLockRequestingRef.current = true;
    try {
      const sentinel = await wakeLock.request("screen");
      if (!liveRef.current) {
        // Share ended while the request was in flight.
        void sentinel.release().catch(() => undefined);
        return;
      }
      wakeLockRef.current = sentinel;
      sentinel.addEventListener("release", () => {
        if (wakeLockRef.current === sentinel) wakeLockRef.current = null;
      });
    } catch {
      // Unsupported / denied / low battery — share goes on.
    } finally {
      wakeLockRequestingRef.current = false;
    }
  }, []);

  const releaseWakeLock = useCallback(() => {
    const sentinel = wakeLockRef.current;
    wakeLockRef.current = null;
    if (sentinel && !sentinel.released) void sentinel.release().catch(() => undefined);
  }, []);

  const sendMediaState = useCallback(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "media-state", video: true, mic: micOnRef.current }));
    }
  }, []);

  const encryptFrame = useCallback(async (kind: 1 | 2, payload: Uint8Array): Promise<Uint8Array> => {
    const seq = kind === 1 ? videoSeqRef.current++ : audioSeqRef.current++;
    const nonce = crypto.getRandomValues(new Uint8Array(12));
    const aad = new TextEncoder().encode(`${roomRef.current}|${kind}|${seq}`);
    const sealed = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: "AES-GCM", iv: nonce as BufferSource, additionalData: aad as BufferSource, tagLength: 128 },
        keyRef.current!,
        payload as BufferSource,
      ),
    );
    const out = new Uint8Array(5 + 12 + sealed.length);
    out[0] = kind;
    new DataView(out.buffer).setUint32(1, seq, false);
    out.set(nonce, 5);
    out.set(sealed, 17);
    return out;
  }, []);

  const sendFrame = useCallback(
    async (kind: 1 | 2, payload: Uint8Array) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN || !keyRef.current) return;
      if (kind === 1) {
        // Backpressure: drop video rather than queue stale frames.
        if (ws.bufferedAmount > 160 * 1024) {
          windowDroppedRef.current++;
          return;
        }
        windowSentRef.current++;
      }
      const frame = await encryptFrame(kind, payload);
      if (ws.readyState === WebSocket.OPEN) ws.send(frame as BufferSource);
    },
    [encryptFrame],
  );

  // ---- receiving viewer frames -------------------------------------------
  const ensurePlayCtx = useCallback(() => {
    if (!playCtxRef.current) {
      playCtxRef.current = new AudioContext();
      playNextRef.current = 0;
      // One persistent gain for viewer voice: speaker toggle
      // sets it 0/boost, so muting is instant and already-queued
      // audio goes silent too.
      const gain = playCtxRef.current.createGain();
      gain.gain.value = speakerOnRef.current ? SPEAKER_GAIN : 0;
      gain.connect(playCtxRef.current.destination);
      playGainRef.current = gain;
    }
    if (playCtxRef.current.state === "suspended") void playCtxRef.current.resume();
    return playCtxRef.current;
  }, []);

  const playPcm = useCallback((pcm: Uint8Array) => {
    const ctx = ensurePlayCtx();
    const samples = Math.floor(pcm.length / 2);
    if (samples === 0) return;
    const buffer = ctx.createBuffer(1, samples, 16000);
    const data = buffer.getChannelData(0);
    const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    for (let i = 0; i < samples; i++) data[i] = view.getInt16(i * 2, true) / 32768;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(playGainRef.current ?? ctx.destination);
    const now = ctx.currentTime;
    // Cap backlog: after a stall, queued voice would play
    // seconds late forever. Drop back to live edge instead.
    if (playNextRef.current > now + 0.25) playNextRef.current = now + 0.05;
    if (playNextRef.current < now) playNextRef.current = now + 0.05;
    src.start(playNextRef.current);
    playNextRef.current += buffer.duration;
  }, [ensurePlayCtx]);

  const onBinary = useCallback(
    async (buf: ArrayBuffer) => {
      const bytes = new Uint8Array(buf);
      if (bytes.length < 1 + 5 + 12 + 16 || !keyRef.current) return;
      // Server prepends the sender-role byte (1 = viewer).
      const frame = bytes.subarray(1);
      const kind = frame[0];
      const seq = new DataView(frame.buffer, frame.byteOffset).getUint32(1, false);
      const nonce = frame.subarray(5, 17);
      const sealed = frame.subarray(17);
      try {
        const aad = new TextEncoder().encode(`${roomRef.current}|${kind}|${seq}`);
        const plain = new Uint8Array(
          await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: nonce as BufferSource, additionalData: aad as BufferSource, tagLength: 128 },
            keyRef.current,
            sealed as BufferSource,
          ),
        );
        if (kind === 1) {
          const url = URL.createObjectURL(new Blob([plain as BufferSource], { type: "image/jpeg" }));
          if (viewerFrameRef.current) URL.revokeObjectURL(viewerFrameRef.current);
          viewerFrameRef.current = url;
          setViewerFrame(url);
          if (!viewerVideoRef.current) {
            viewerVideoRef.current = true;
            patch({ viewerVideo: true });
          }
        } else if (kind === 2) {
          playPcm(plain);
        }
      } catch {
        // Undecryptable frame — drop it, like the phone does.
      }
    },
    [patch, playPcm],
  );

  const onText = useCallback(
    (text: string) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(text);
      } catch {
        return;
      }
      switch (msg.type) {
        case "ready":
          reconnectDelayRef.current = 1000;
          patch({ phase: "live" });
          sendMediaState();
          void acquireWakeLock();
          break;
        case "viewers":
          patch({
            viewers: Number(msg.count ?? 0),
            appViewers: Number(msg.app_count ?? 0),
            webViewers: Number(msg.web_count ?? 0),
          });
          break;
        case "peer-joined":
          patch({ viewerName: String(msg.username ?? "") });
          break;
        case "peer-left":
          viewerVideoRef.current = false;
          patch({ viewerName: "", viewerVideo: false, viewerMic: false });
          if (viewerFrameRef.current) URL.revokeObjectURL(viewerFrameRef.current);
          viewerFrameRef.current = "";
          setViewerFrame("");
          break;
        case "peer-media": {
          const name = String(msg.username ?? "");
          viewerVideoRef.current = Boolean(msg.video);
          if (!msg.video && viewerFrameRef.current) {
            // Camera off: drop the last frame so the panel
            // swaps back from big viewer to host preview
            // instead of freezing on a stale picture.
            URL.revokeObjectURL(viewerFrameRef.current);
            viewerFrameRef.current = "";
            setViewerFrame("");
          }
          patch({
            viewerVideo: Boolean(msg.video),
            viewerMic: Boolean(msg.mic),
            ...(name ? { viewerName: name } : {}),
          });
          break;
        }
        case "ended":
          void stopRef.current();
          patch({ phase: "idle", error: "The share ended." });
          break;
        case "error":
          patch({ error: String(msg.message ?? "Share error") });
          break;
      }
    },
    [patch, sendMediaState, acquireWakeLock],
  );

  const connectRelay = useCallback(() => {
    if (!liveRef.current) return;
    const ws = new WebSocket(relayUrl(token));
    ws.binaryType = "arraybuffer";
    wsRef.current = ws;
    ws.onopen = () => {
      ws.send(
        JSON.stringify({ type: "host", room_id: roomRef.current, password_hash: passwordHashRef.current }),
      );
    };
    ws.onmessage = (e) => {
      if (typeof e.data === "string") onText(e.data);
      else void onBinary(e.data as ArrayBuffer);
    };
    ws.onclose = () => {
      if (!liveRef.current) return;
      // Host grace on the server is 10 minutes — keep retrying
      // with backoff so a network blip resumes the share.
      reconnectTimerRef.current = setTimeout(connectRelay, reconnectDelayRef.current);
      reconnectDelayRef.current = Math.min(10000, reconnectDelayRef.current * 2);
    };
    ws.onerror = () => ws.close();
  }, [token, onText, onBinary]);

  // ---- capture -------------------------------------------------------------
  const captureLoop = useCallback(
    (video: HTMLVideoElement, canvas: HTMLCanvasElement) => {
      if (!liveRef.current) return;
      const tier = TIERS[tierRef.current];
      captureTimerRef.current = setTimeout(() => captureLoop(video, canvas), tier.intervalMs);
      if (video.readyState < 2 || video.videoWidth === 0) return;
      // Skip while the previous frame is still encoding /
      // encrypting: piling up stale frames is what makes the
      // share feel laggy instead of smooth.
      if (encodingRef.current) return;
      const scale = Math.min(1, tier.maxWidth / video.videoWidth);
      const w = Math.max(2, Math.round(video.videoWidth * scale));
      const h = Math.max(2, Math.round(video.videoHeight * scale));
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      encodingRef.current = true;
      canvas.toBlob(
        (blob) => {
          if (!blob || !liveRef.current) {
            encodingRef.current = false;
            return;
          }
          void blob
            .arrayBuffer()
            .then((buf) => sendFrame(1, new Uint8Array(buf)))
            .finally(() => {
              encodingRef.current = false;
            });
        },
        "image/jpeg",
        tier.quality,
      );
      // Quality adaptation, mirroring the phone's windows.
      const now = Date.now();
      if (windowStartRef.current === 0) windowStartRef.current = now;
      if (now - windowStartRef.current >= 2000) {
        const sent = windowSentRef.current;
        const dropped = windowDroppedRef.current;
        const ratio = sent + dropped > 0 ? dropped / (sent + dropped) : 0;
        if (ratio > 0.25 && tierRef.current > 0) {
          tierRef.current--;
          goodWindowsRef.current = 0;
        } else if (ratio < 0.1) {
          goodWindowsRef.current++;
          if (goodWindowsRef.current >= 3 && tierRef.current < 2) {
            tierRef.current++;
            goodWindowsRef.current = 0;
          }
        } else {
          goodWindowsRef.current = 0;
        }
        windowSentRef.current = 0;
        windowDroppedRef.current = 0;
        windowStartRef.current = now;
      }
    },
    [sendFrame],
  );

  const startMic = useCallback(async () => {
    try {
      const mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      micStreamRef.current = mic;
      const ctx = new AudioContext();
      if (ctx.state === "suspended") void ctx.resume();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(mic);
      const micGain = ctx.createGain();
      micGain.gain.value = MIC_GAIN;
      // 2048 (was 4096): half the capture latency. The
      // decimation below accumulates into `pending` and
      // slices exact 640-sample chunks, so any input block
      // size stays correct.
      const processor = ctx.createScriptProcessor(2048, 1, 1);
      const ratio = ctx.sampleRate / 16000;
      let pending: number[] = [];
      processor.onaudioprocess = (e) => {
        if (!liveRef.current || !micOnRef.current) return;
        const input = e.inputBuffer.getChannelData(0);
        const outLen = Math.floor(input.length / ratio);
        for (let i = 0; i < outLen; i++) {
          const v = input[Math.floor(i * ratio)];
          pending.push(Math.max(-32768, Math.min(32767, Math.round(v * 32767))));
        }
        while (pending.length >= 640) {
          const chunk = pending.slice(0, 640);
          pending = pending.slice(640);
          const bytes = new Uint8Array(1280);
          const view = new DataView(bytes.buffer);
          chunk.forEach((s, i) => view.setInt16(i * 2, s, true));
          void sendFrame(2, bytes);
        }
      };
      // Mic -> boost -> processor. The processor's output
      // buffer is never written (silence), so connecting it
      // to destination only keeps onaudioprocess firing —
      // no feedback path.
      source.connect(micGain);
      micGain.connect(processor);
      processor.connect(ctx.destination);
    } catch {
      micOnRef.current = false;
      patch({ micOn: false });
    }
  }, [patch, sendFrame]);

  const stop = useCallback(async () => {
    const wasLive = liveRef.current;
    liveRef.current = false;
    releaseWakeLock();
    if (captureTimerRef.current) clearTimeout(captureTimerRef.current);
    if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
    const ws = wsRef.current;
    if (ws) {
      try {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "leave" }));
      } catch {
        // Socket already gone.
      }
      ws.close();
      wsRef.current = null;
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    micStreamRef.current = null;
    setLocalStream(null);
    void audioCtxRef.current?.close().catch(() => undefined);
    void playCtxRef.current?.close().catch(() => undefined);
    audioCtxRef.current = null;
    playCtxRef.current = null;
    playGainRef.current = null;
    encodingRef.current = false;
    viewerVideoRef.current = false;
    if (viewerFrameRef.current) URL.revokeObjectURL(viewerFrameRef.current);
    viewerFrameRef.current = "";
    setViewerFrame("");
    const room = roomRef.current;
    roomRef.current = "";
    keyRef.current = null;
    if (wasLive && room) {
      await apiFetch("/share/revoke", { method: "POST", token, body: { room_id: room } }).catch(
        () => undefined,
      );
    }
    setStatus({ ...IDLE, micOn: micOnRef.current, speakerOn: speakerOnRef.current });
  }, [token, releaseWakeLock]);

  const stopRef = useRef(stop);
  stopRef.current = stop;

  const start = useCallback(async () => {
    if (liveRef.current) return;
    patch({ phase: "starting", error: "" });
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 15, max: 30 } },
        audio: false,
      });
    } catch {
      patch({ phase: "idle", error: "Screen sharing was cancelled or blocked by the browser." });
      return;
    }
    try {
      const password = b64url(crypto.getRandomValues(new Uint8Array(24)));
      const passwordHash = await sha256Hex(password);
      const created = await apiFetch<{ room_id: string }>("/share/create", {
        method: "POST",
        token,
        body: { viewer_username: "*", kind: "screen", password_hash: passwordHash },
      });
      roomRef.current = created.room_id;
      passwordRef.current = password;
      passwordHashRef.current = passwordHash;
      keyRef.current = await deriveKey(created.room_id, password);
      videoSeqRef.current = 0;
      audioSeqRef.current = 0;
      tierRef.current = 1;
      liveRef.current = true;
      void acquireWakeLock();
      streamRef.current = stream;
      setLocalStream(stream);
      patch({
        phase: "live",
        link: `${API_URL}/share/${created.room_id}#${password}`,
        viewers: 0,
        appViewers: 0,
        webViewers: 0,
        viewerName: "",
        micOn: micOnRef.current,
        speakerOn: speakerOnRef.current,
      });
      stream.getVideoTracks()[0]?.addEventListener("ended", () => void stopRef.current());
      connectRelay();
      const video = document.createElement("video");
      video.srcObject = stream;
      video.muted = true;
      await video.play().catch(() => undefined);
      captureLoop(video, document.createElement("canvas"));
      void startMic();
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      liveRef.current = false;
      releaseWakeLock();
      patch({
        phase: "error",
        error: e instanceof ApiError ? e.message : "Could not start the share. Try again.",
      });
    }
  }, [token, patch, connectRelay, captureLoop, startMic, acquireWakeLock, releaseWakeLock]);

  const toggleMic = useCallback(() => {
    micOnRef.current = !micOnRef.current;
    patch({ micOn: micOnRef.current });
    sendMediaState();
  }, [patch, sendMediaState]);

  const toggleSpeaker = useCallback(() => {
    speakerOnRef.current = !speakerOnRef.current;
    patch({ speakerOn: speakerOnRef.current });
    // The click is a user gesture: creating/resuming the
    // playback context here means viewer voice can actually
    // start (browsers block audio before a gesture).
    ensurePlayCtx();
    if (playGainRef.current) playGainRef.current.gain.value = speakerOnRef.current ? SPEAKER_GAIN : 0;
  }, [patch, ensurePlayCtx]);

  useEffect(() => {
    // The browser drops the wake lock when the tab is
    // hidden; take it again when the user comes back to a
    // still-live share.
    const onVisibility = () => {
      if (document.visibilityState === "visible" && liveRef.current) void acquireWakeLock();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      void stopRef.current();
    };
  }, [acquireWakeLock]);

  return { status, localStream, viewerFrame, start, stop, toggleMic, toggleSpeaker };
}
