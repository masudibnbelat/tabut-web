// Live smoke test against a LOCAL Tabut 1.5.0 server — never the live
// tabut.onrender.com, never a real account.
//
//   1. Start the server first (fresh temp DB):
//        DATABASE_PATH=/tmp/tabut-smoke-1.5.0.db TOKEN_SECRET=smoke-test-secret \
//          PORT=18099 ./target/debug/buraq-server
//   2. Run:
//        NEXT_PUBLIC_TABUT_API_URL=http://127.0.0.1:18099 node tests/smoke-local.ts
//
// What it proves end to end through the real server:
//   - two throwaway users register + log in
//   - each registers a web device, the "phone" approves it (the approve
//     call is made with the owner's own token, exactly as the phone app
//     will), prekeys upload
//   - device A encrypts a 1-1 message for device B (per-device X3DH),
//     sends it with to_device, B receives it live and decrypts it
//   - A sends a sync copy to its own second device A2 (sync:true);
//     A2 decrypts the sync payload and files it as A's own sent message
//   - a user with NO devices (old phone app) still gets the legacy
//     plaintext envelope on the legacy socket
//   - a device never sees another device's envelopes (isolation)

import {
  E2eeClient,
  createServerE2eeApi,
  memoryStore,
} from "../src/lib/e2ee.ts";
import {
  decodeEnvelope,
  encodeEnvelope,
  newId,
} from "../src/lib/tabut.ts";

const BASE = process.env.NEXT_PUBLIC_TABUT_API_URL ?? "http://127.0.0.1:18099";
const WS_BASE = BASE.replace(/^http:/, "ws:").replace(/^https:/, "wss:");

let failures = 0;
function check(name: string, ok: boolean, extra = ""): void {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? ` — ${extra}` : ""}`);
  if (!ok) failures++;
}

async function api(path: string, opts: { method?: string; token?: string; body?: unknown } = {}): Promise<unknown> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts.token) headers["Authorization"] = `Bearer ${opts.token}`;
  const res = await fetch(`${BASE}${path}`, {
    method: opts.method ?? "GET",
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${opts.method ?? "GET"} ${path} -> ${res.status}: ${text}`);
  return text ? JSON.parse(text) : {};
}

function randomB64(bytes = 32): string {
  const b = new Uint8Array(bytes);
  crypto.getRandomValues(b);
  let bin = "";
  b.forEach((x) => {
    bin += String.fromCharCode(x);
  });
  return btoa(bin);
}

interface WsClient {
  ws: WebSocket;
  frames: Record<string, unknown>[];
  waitFor: (pred: (f: Record<string, unknown>) => boolean, timeoutMs?: number) => Promise<Record<string, unknown>>;
  send: (obj: Record<string, unknown>) => void;
  close: () => void;
}

async function connectWs(token: string, deviceId?: string): Promise<WsClient> {
  const url = `${WS_BASE}/ws?token=${encodeURIComponent(token)}${deviceId ? `&device_id=${encodeURIComponent(deviceId)}` : ""}`;
  const ws = new WebSocket(url);
  const frames: Record<string, unknown>[] = [];
  const waiters: { pred: (f: Record<string, unknown>) => boolean; resolve: (f: Record<string, unknown>) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }[] = [];
  ws.onmessage = (ev) => {
    let f: Record<string, unknown>;
    try {
      f = JSON.parse(String(ev.data)) as Record<string, unknown>;
    } catch {
      return;
    }
    frames.push(f);
    for (let i = waiters.length - 1; i >= 0; i--) {
      if (waiters[i].pred(f)) {
        clearTimeout(waiters[i].timer);
        waiters[i].resolve(f);
        waiters.splice(i, 1);
      }
    }
  };
  await new Promise<void>((resolve, reject) => {
    ws.onopen = () => resolve();
    ws.onerror = () => reject(new Error(`ws connect failed: ${url}`));
    setTimeout(() => reject(new Error(`ws connect timeout: ${url}`)), 5000);
  });
  return {
    ws,
    frames,
    waitFor: (pred, timeoutMs = 8000) =>
      new Promise((resolve, reject) => {
        const found = frames.find(pred);
        if (found) return resolve(found);
        const timer = setTimeout(() => reject(new Error("waitFor timeout")), timeoutMs);
        waiters.push({ pred, resolve, reject, timer });
      }),
    send: (obj) => ws.send(JSON.stringify(obj)),
    close: () => ws.close(),
  };
}

async function registerUser(username: string): Promise<{ token: string; user_id: string }> {
  const password = "smoke-pass-123";
  await api("/register", { method: "POST", body: { username, password, public_key: randomB64(32) } });
  const login = (await api("/login", { method: "POST", body: { username, password } })) as {
    token: string;
    user_id: string;
  };
  return { token: login.token, user_id: login.user_id };
}

interface DeviceSetup {
  client: E2eeClient;
  deviceId: string;
  ws: WsClient;
}

async function setupDevice(username: string, token: string, deviceId: string): Promise<DeviceSetup> {
  const client = new E2eeClient({
    store: memoryStore(),
    api: createServerE2eeApi(token),
    myUsername: () => username,
  });
  client.setDeviceRecord({ device_id: deviceId, approved: false });
  const { pub } = await client.ensureIdentity();
  let pubB64 = "";
  pub.forEach((b) => {
    pubB64 += String.fromCharCode(b);
  });
  pubB64 = btoa(pubB64);
  const reg = (await api("/devices/register", {
    method: "POST",
    token,
    body: { device_id: deviceId, name: "Tabut Web (smoke)", platform: "web", public_key: pubB64 },
  })) as { device_id: string; approved: boolean };
  check(`device ${deviceId} registers unapproved`, reg.approved === false && reg.device_id === deviceId);
  // The phone's tap: approve with the owner's own token.
  const appr = (await api(`/devices/${encodeURIComponent(deviceId)}/approve`, { method: "POST", token })) as {
    approved: boolean;
  };
  check(`device ${deviceId} approved by owner`, appr.approved === true);
  await client.ensurePrekeys(deviceId);
  const ws = await connectWs(token, deviceId);
  return { client, deviceId, ws };
}

async function main(): Promise<void> {
  const health = (await api("/health")) as { version: string };
  check("local server is 1.5.0", health.version === "1.5.0", `version=${health.version}`);
  const suffix = String(Date.now() % 100000);
  const aliceName = `smokealice${suffix}`;
  const bobName = `smokebob${suffix}`;
  const carolName = `smokecarol${suffix}`;

  const alice = await registerUser(aliceName);
  const bob = await registerUser(bobName);
  const carol = await registerUser(carolName);
  check("three throwaway users registered + logged in", Boolean(alice.token && bob.token && carol.token));

  const a = await setupDevice(aliceName, alice.token, `alice-web-${suffix}`);
  const b = await setupDevice(bobName, bob.token, `bob-web-${suffix}`);
  const a2 = await setupDevice(aliceName, alice.token, `alice-web2-${suffix}`);

  // --- 1. A -> B encrypted 1-1 ------------------------------------------
  const bobDevices = await a.client.peerDevices(bobName);
  check("A sees B's approved device", bobDevices.length === 1 && bobDevices[0].device_id === b.deviceId);
  const wire = await a.client.encryptFor(bobName, b.deviceId, bobDevices[0].public_key, "hello from A (smoke)");
  check("A's wire is e2ee3 (X3DH init)", wire.startsWith("e2ee3.1."));
  const localId = newId();
  const frameId = newId();
  a.ws.send({
    type: "send",
    to: bobName,
    to_device: b.deviceId,
    envelope: encodeEnvelope({ from: aliceName, kind: "message", text: wire }),
    id: frameId,
  });
  const got = await b.ws.waitFor((f) => f.type === "message" && typeof f.envelope === "string");
  const env = decodeEnvelope(got.envelope as string);
  check("B receives the frame live", env?.from === aliceName && typeof env?.text === "string");
  const dec = await b.client.decryptFrom(aliceName, env!.text as string);
  check("B decrypts A's message", dec.text === "hello from A (smoke)", `got=${dec.text}`);
  check("B knows it came from A's device", dec.deviceId === a.deviceId, `device=${dec.deviceId}`);
  // B acks it (deletes only B's stored copy).
  b.ws.send({ type: "ack", id: got.id as string });
  // Reply back: B -> A (ratchet continuation, e2ee2).
  const aliceDevices = await b.client.peerDevices(aliceName);
  const wireBack = await b.client.encryptFor(aliceName, a.deviceId, aliceDevices.find((d) => d.device_id === a.deviceId)!.public_key, "hi back from B");
  check("B's reply wire is e2ee2 (ratchet continuation)", wireBack.startsWith("e2ee2."));
  b.ws.send({
    type: "send",
    to: aliceName,
    to_device: a.deviceId,
    envelope: encodeEnvelope({ from: bobName, kind: "message", text: wireBack }),
    id: newId(),
  });
  const gotBack = await a.ws.waitFor((f) => f.type === "message" && f.id !== got.id);
  const envBack = decodeEnvelope(gotBack.envelope as string);
  const decBack = await a.client.decryptFrom(bobName, envBack!.text as string);
  check("A decrypts B's reply", decBack.text === "hi back from B");

  // --- 2. Sync copy A -> A2 ----------------------------------------------
  const syncPayload = E2eeClient.syncPayload(bobName, "message", "hello from A (smoke)", localId);
  const myDevices = (await api("/devices", { token: alice.token })) as {
    devices: { device_id: string; public_key: string; approved: boolean }[];
  };
  const a2entry = myDevices.devices.find((d) => d.device_id === a2.deviceId)!;
  const syncWire = await a.client.encryptFor(aliceName, a2.deviceId, a2entry.public_key, syncPayload);
  a.ws.send({
    type: "send",
    to: aliceName,
    to_device: a2.deviceId,
    envelope: encodeEnvelope({ from: aliceName, kind: "message", text: syncWire }),
    sync: true,
    id: newId(),
  });
  const syncFrame = await a2.ws.waitFor((f) => f.type === "message" && f.sync === true);
  const syncEnv = decodeEnvelope(syncFrame.envelope as string);
  const syncDec = await a2.client.decryptFrom(aliceName, syncEnv!.text as string);
  const payload = E2eeClient.parseSyncPayload(syncDec.text);
  check("A2 receives the sync copy flagged sync:true", syncFrame.sync === true);
  check(
    "A2's sync payload names the real peer + text + primary id",
    payload?.to === bobName && payload?.text === "hello from A (smoke)" && payload?.syncOf === localId,
  );

  // --- 3. Legacy fallback: Carol has no devices ---------------------------
  const carolDevices = await a.client.peerDevices(carolName);
  check("Carol (old app) has no devices listed", carolDevices.length === 0);
  const carolWs = await connectWs(carol.token); // legacy slot, no device_id
  const plainText = "plain hello to carol (not e2ee)";
  a.ws.send({
    type: "send",
    to: carolName,
    envelope: encodeEnvelope({ from: aliceName, kind: "message", text: plainText }),
    id: newId(),
  });
  const carolGot = await carolWs.waitFor((f) => f.type === "message" && typeof f.envelope === "string");
  const carolEnv = decodeEnvelope(carolGot.envelope as string);
  check("Carol's legacy socket gets the plaintext envelope", carolEnv?.text === plainText);
  // Isolation: B's device must NOT have received Carol's message.
  await new Promise((r) => setTimeout(r, 500));
  const bSawCarol = b.ws.frames.some((f) => {
    if (f.type !== "message" || typeof f.envelope !== "string") return false;
    return decodeEnvelope(f.envelope)?.text === plainText;
  });
  check("B's device did not receive Carol's message", !bSawCarol);

  // --- 4. Unlink stops delivery -------------------------------------------
  await api(`/devices/${encodeURIComponent(b.deviceId)}`, { method: "DELETE", token: bob.token });
  const afterDelete = await b.client.peerDevices(bobName, true);
  check("deleted device disappears from the directory", afterDelete.length === 0);

  a.ws.close();
  b.ws.close();
  a2.ws.close();
  carolWs.close();

  console.log(failures === 0 ? "\nSMOKE: ALL PASS" : `\nSMOKE: ${failures} FAILURE(S)`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error("SMOKE ERROR:", e);
  process.exit(1);
});
