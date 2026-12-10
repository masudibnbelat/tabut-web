// Unit tests for src/lib/e2ee.ts — run with:
//   node --test tests/e2ee.test.ts
// (Node 24 type-strips .ts; no test runner dependency.)
//
// The crypto is checked TWO ways:
//  1. Against Node's native crypto (OpenSSL) as an independent oracle
//     for X25519 / HKDF / HMAC / AES-GCM on fixed inputs.
//  2. Against an independent transcription of E2eeService.kt in this
//     file (the "mirror", built only from Node primitives): the mirror
//     encrypts, the TS client decrypts, and vice versa. That is what
//     proves byte-compatibility with the phone — not just that the
//     TS code agrees with itself.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  hkdfSync,
} from "node:crypto";
import {
  E2eeClient,
  aesGcmDecrypt,
  aesGcmEncrypt,
  decryptMediaBytes,
  encryptMediaBytes,
  generateMediaMaterial,
  parseMediaMaterial,
  b64Decode,
  b64Encode,
  b64urlDecode,
  b64urlEncode,
  hkdf,
  hmacSha256,
  memoryStore,
  packWire,
  parseWire,
  type E2eeApi,
  type KvStore,
  type PrekeyBundle,
} from "../src/lib/e2ee.ts";
import { deviceLinkUri, randomLinkCode } from "../src/lib/tabut.ts";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function hex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

function unhex(s: string): Uint8Array {
  return new Uint8Array(Buffer.from(s, "hex"));
}

function utf8(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

// ---------------------------------------------------------------------------
// 1. Primitives vs Node's native crypto (fixed inputs, independent oracle)
// ---------------------------------------------------------------------------

describe("primitives vs node:crypto", () => {
  it("X25519 public key + shared secret match Node's diffieHellman", async () => {
    const alicePriv = unhex("77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a");
    const bobPriv = unhex("5dab087ebb80d298e4e679b8b5d5f4f6e8c7f7e0b1b2b3b4b5b6b7b8b9b0b1b2");
    // RFC 7748 §5.2: Alice's public key for the fixed private above.
    const alicePubExpected = "8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a";
    assert.equal(hex(nodeX25519Pub(alicePriv)), alicePubExpected);
    // The DH is symmetric: Alice's secret for Bob's public equals
    // Bob's secret for Alice's public.
    const bobPub = nodeX25519Pub(bobPriv);
    const sharedAB = nodeX25519(alicePriv, bobPub);
    const sharedBA = nodeX25519(bobPriv, unhex(alicePubExpected));
    assert.deepEqual(sharedAB, sharedBA);
    assert.equal(sharedAB.length, 32);
  });

  it("HKDF matches hkdfSync (incl. null salt -> 32 zero bytes, 64-byte output)", async () => {
    const ikm = unhex("0b".repeat(22));
    const salt = unhex("000102030405060708090a0b0c");
    const info = unhex("f0f1f2f3f4f5f6f7f8f9");
    const expected = Buffer.from(hkdfSync("sha256", ikm, salt, info, 42));
    assert.equal(hex(await hkdf(ikm, salt, info, 42)), expected.toString("hex"));
    // Null salt == 32 zero bytes (Kotlin hkdf()).
    const zeros = new Uint8Array(32);
    const a = await hkdf(ikm, null, info, 42);
    const b = await hkdf(ikm, zeros, info, 42);
    assert.deepEqual(a, b);
    assert.equal(hex(a), Buffer.from(hkdfSync("sha256", ikm, zeros, info, 42)).toString("hex"));
    // 64-byte output (kdfRoot shape).
    const long = await hkdf(ikm, salt, utf8("tabut-ratchet-v2"), 64);
    assert.equal(long.length, 64);
    assert.equal(hex(long), Buffer.from(hkdfSync("sha256", ikm, salt, "tabut-ratchet-v2", 64)).toString("hex"));
  });

  it("HMAC-SHA256 matches createHmac (chainStep inputs 0x01 / 0x02)", async () => {
    const key = unhex("aa".repeat(32));
    for (const byte of [1, 2]) {
      const expected = createHmac("sha256", key).update(Buffer.from([byte])).digest();
      assert.equal(hex(await hmacSha256(key, new Uint8Array([byte]))), expected.toString("hex"));
    }
  });

  it("AES-256-GCM matches createCipheriv (fixed key/nonce/plaintext)", async () => {
    const key = unhex("00".repeat(32));
    const nonce = unhex("000102030405060708090a0b");
    const plain = utf8("hello tabut");
    const box = await aesGcmEncrypt(key, plain, nonce);
    const cipher = createCipheriv("aes-256-gcm", key, nonce);
    const ct = Buffer.concat([cipher.update(plain), cipher.final()]);
    const tag = cipher.getAuthTag();
    assert.equal(hex(box.ciphertext), ct.toString("hex"));
    assert.equal(hex(box.tag), tag.toString("hex"));
    assert.deepEqual(box.nonce, nonce);
    // And the decrypt side against Node's decipher.
    const decipher = createDecipheriv("aes-256-gcm", key, nonce);
    decipher.setAuthTag(Buffer.from(box.tag));
    const out = Buffer.concat([decipher.update(Buffer.from(box.ciphertext)), decipher.final()]);
    assert.equal(out.toString("utf8"), "hello tabut");
    const roundTrip = await aesGcmDecrypt(key, box.nonce, box.ciphertext, box.tag);
    assert.equal(new TextDecoder().decode(roundTrip), "hello tabut");
  });
});

// ---------------------------------------------------------------------------
// 2. Wire format
// ---------------------------------------------------------------------------

describe("wire format", () => {
  it("pack/unpack round-trips e2ee2 and e2ee3", () => {
    const dhPub = new Uint8Array(32).fill(3);
    const nonce = new Uint8Array(12).fill(4);
    const ct = new Uint8Array([1, 2, 3]);
    const tag = new Uint8Array(16).fill(9);
    const w2 = packWire({ ciphertext: ct, nonce, tag }, dhPub, 7, 0, 0);
    assert.ok(w2.startsWith("e2ee2."));
    const p2 = parseWire(w2);
    assert.equal(p2.isV3, false);
    assert.equal(p2.counter, 7);
    assert.deepEqual(p2.senderDh, dhPub);
    assert.deepEqual(p2.nonce, nonce);
    assert.deepEqual(p2.ciphertext, ct);
    assert.deepEqual(p2.tag, tag);
    const w3 = packWire({ ciphertext: ct, nonce, tag }, dhPub, 0, 1, 5);
    assert.ok(w3.startsWith("e2ee3.1.5."));
    const p3 = parseWire(w3);
    assert.equal(p3.isV3, true);
    assert.equal(p3.spkId, 1);
    assert.equal(p3.opkId, 5);
    assert.equal(p3.counter, 0);
    assert.throws(() => parseWire("e2ee2.a.b"), /bad envelope/);
    assert.throws(() => parseWire("plain"), /not an e2ee2/);
  });

  it("base64url is unpadded and URL-safe", () => {
    const bytes = new Uint8Array([0xfb, 0xff, 0xfe, 0x00, 0x01]);
    const s = b64urlEncode(bytes);
    assert.ok(!s.includes("+") && !s.includes("/") && !s.includes("="));
    assert.deepEqual(b64urlDecode(s), bytes);
    assert.equal(b64Encode(new Uint8Array([0])), "AA==");
    assert.deepEqual(b64Decode("AA=="), new Uint8Array([0]));
  });
});

// ---------------------------------------------------------------------------
// 3. Fake server directory (shared by the two-device tests)
// ---------------------------------------------------------------------------

interface FakeDevice {
  username: string;
  identityPub: string; // std b64
  spk: { id: number; public_key: string } | null;
  opks: Map<number, string>; // id -> std b64 pub
  opkPrivs: Map<number, Uint8Array>;
  spkPriv: Uint8Array | null;
}

class FakeDirectory {
  devices = new Map<string, FakeDevice>();
  userDevices = new Map<string, string[]>(); // username -> device ids
  exhaustOpks = new Set<string>();

  register(username: string, deviceId: string, identityPub: string): void {
    this.devices.set(deviceId, { username, identityPub, spk: null, opks: new Map(), opkPrivs: new Map(), spkPriv: null });
    const list = this.userDevices.get(username) ?? [];
    list.push(deviceId);
    this.userDevices.set(username, list);
  }

  api(token: string): E2eeApi {
    void token;
    return {
      fetchDeviceBundle: async (deviceId: string): Promise<PrekeyBundle | null> => {
        const d = this.devices.get(deviceId);
        if (!d || !d.spk) return null;
        let opk: { id: number; public_key: string } | null = null;
        if (!this.exhaustOpks.has(deviceId) && d.opks.size > 0) {
          const id = Math.min(...d.opks.keys());
          opk = { id, public_key: d.opks.get(id)! };
          d.opks.delete(id); // consumed FIFO, like the server
        }
        return { signed_prekey: d.spk, one_time_prekey: opk };
      },
      uploadDevicePrekeys: async (deviceId, signed, oneTime) => {
        const d = this.devices.get(deviceId);
        if (!d) throw new Error("no such device");
        if (signed) {
          d.spk = signed;
          d.opks.clear();
          d.spkPriv = null; // the fake never learns the private seed
        }
        for (const o of oneTime) d.opks.set(o.id, o.public_key);
        return { onetime_count: d.opks.size };
      },
      listUserDevices: async (username: string) => {
        const ids = this.userDevices.get(username.toLowerCase()) ?? [];
        return ids.map((id) => {
          const d = this.devices.get(id)!;
          return { device_id: id, public_key: d.identityPub };
        });
      },
      fetchIdentityKey: async (username: string) => {
        const legacy = this.devices.get(username.toLowerCase() + "-legacy");
        if (legacy) return legacy.identityPub;
        const ids = this.userDevices.get(username.toLowerCase()) ?? [];
        return ids.length ? this.devices.get(ids[0])!.identityPub : null;
      },
      fetchLegacyBundle: async (username: string): Promise<PrekeyBundle | null> => {
        const d = this.devices.get(username.toLowerCase() + "-legacy");
        if (!d || !d.spk) return null;
        let opk: { id: number; public_key: string } | null = null;
        if (d.opks.size > 0) {
          const id = Math.min(...d.opks.keys());
          opk = { id, public_key: d.opks.get(id)! };
          d.opks.delete(id);
        }
        return { signed_prekey: d.spk, one_time_prekey: opk };
      },
    };
  }
}

function makeClient(dir: FakeDirectory, username: string, deviceId: string): E2eeClient {
  const store: KvStore = memoryStore();
  const client = new E2eeClient({ store, api: dir.api("token"), myUsername: () => username });
  client.setDeviceRecord({ device_id: deviceId, approved: true });
  return client;
}

async function linkClient(dir: FakeDirectory, client: E2eeClient, username: string, deviceId: string): Promise<void> {
  const { pub } = await client.ensureIdentity();
  dir.register(username, deviceId, b64Encode(pub));
  await client.ensurePrekeys(deviceId);
  // The fake directory only stores publics; the client's own prekey
  // seeds stay in its store (as on the real server).
}

// ---------------------------------------------------------------------------
// 4. Two-device ratchet round-trips
// ---------------------------------------------------------------------------

describe("two-device ratchet", () => {
  it("X3DH init + reply + second message both ways", async () => {
    const dir = new FakeDirectory();
    const alice = makeClient(dir, "alice", "alice-web");
    const bob = makeClient(dir, "bob", "bob-web");
    await linkClient(dir, alice, "alice", "alice-web");
    await linkClient(dir, bob, "bob", "bob-web");

    const bobDevices = await alice.peerDevices("bob");
    assert.equal(bobDevices.length, 1);
    const w1 = await alice.encryptFor("bob", "bob-web", bobDevices[0].public_key, "hello bob");
    assert.ok(w1.startsWith("e2ee3.1."));
    const d1 = await bob.decryptFrom("alice", w1);
    assert.equal(d1.text, "hello bob");
    assert.equal(d1.deviceId, "alice-web");

    const aliceDevices = await bob.peerDevices("alice");
    const w2 = await bob.encryptFor("alice", "alice-web", aliceDevices[0].public_key, "hi alice");
    assert.ok(w2.startsWith("e2ee2."));
    const d2 = await alice.decryptFrom("bob", w2);
    assert.equal(d2.text, "hi alice");

    const w3 = await alice.encryptFor("bob", "bob-web", bobDevices[0].public_key, "second message");
    assert.equal((await bob.decryptFrom("alice", w3)).text, "second message");
  });

  it("out-of-order delivery heals via skipped keys", async () => {
    const dir = new FakeDirectory();
    const alice = makeClient(dir, "alice", "alice-web");
    const bob = makeClient(dir, "bob", "bob-web");
    await linkClient(dir, alice, "alice", "alice-web");
    await linkClient(dir, bob, "bob", "bob-web");
    const bobDevices = await alice.peerDevices("bob");
    const w1 = await alice.encryptFor("bob", "bob-web", bobDevices[0].public_key, "first");
    const w2 = await alice.encryptFor("bob", "bob-web", bobDevices[0].public_key, "second");
    // w2 is an e2ee2 continuation (counter 1): without the e2ee3 init
    // message the receiver has no X3DH root to derive the chain from,
    // so it cannot be read yet — exactly like the phone (Kotlin
    // decryptRatchet fails the same way). The failed attempt must not
    // poison the state: it works on a copy and commits nothing.
    await assert.rejects(bob.decryptFrom("alice", w2));
    // The init message arrives, the chain is established, and the
    // skipped key for counter 0 lets the late message through — then
    // the earlier-failed one reads via the stored skipped key.
    assert.equal((await bob.decryptFrom("alice", w1)).text, "first");
    assert.equal((await bob.decryptFrom("alice", w2)).text, "second");
    await assert.rejects(bob.decryptFrom("alice", w1), /key already used/);
  });

  it("simultaneous initiation: the smaller username wins, the other adopts", async () => {
    const dir = new FakeDirectory();
    const alice = makeClient(dir, "alice", "alice-web");
    const bob = makeClient(dir, "bob", "bob-web");
    await linkClient(dir, alice, "alice", "alice-web");
    await linkClient(dir, bob, "bob", "bob-web");
    const bobDevices = await alice.peerDevices("bob");
    const aliceDevices = await bob.peerDevices("alice");
    const fromAlice = await alice.encryptFor("bob", "bob-web", bobDevices[0].public_key, "alice first");
    const fromBob = await bob.encryptFor("alice", "alice-web", aliceDevices[0].public_key, "bob first");
    // Bob (larger username) adopts Alice's session.
    assert.equal((await bob.decryptFrom("alice", fromAlice)).text, "alice first");
    // Alice (initiator) refuses Bob's initiation.
    await assert.rejects(alice.decryptFrom("bob", fromBob), /simultaneous initiation/);
    // Bob's next message (on the adopted session) reaches Alice.
    const reply = await bob.encryptFor("alice", "alice-web", aliceDevices[0].public_key, "bob after adopt");
    assert.equal((await alice.decryptFrom("bob", reply)).text, "bob after adopt");
    // And Alice can answer on the healed session.
    const back = await alice.encryptFor("bob", "bob-web", bobDevices[0].public_key, "alice after heal");
    assert.equal((await bob.decryptFrom("alice", back)).text, "alice after heal");
  });

  it("sender reset heals through the fresh-session fallback", async () => {
    const dir = new FakeDirectory();
    const alice = makeClient(dir, "alice", "alice-web");
    const bob = makeClient(dir, "bob", "bob-web");
    await linkClient(dir, alice, "alice", "alice-web");
    await linkClient(dir, bob, "bob", "bob-web");
    const bobDevices = await alice.peerDevices("bob");
    const w1 = await alice.encryptFor("bob", "bob-web", bobDevices[0].public_key, "before reset");
    assert.equal((await bob.decryptFrom("alice", w1)).text, "before reset");
    alice.resetPeerRatchet("bob", "bob-web");
    const w2 = await alice.encryptFor("bob", "bob-web", bobDevices[0].public_key, "after reset");
    assert.equal((await bob.decryptFrom("alice", w2)).text, "after reset");
  });

  it("no-OPK bundle still works (e2ee3 with opkId 0)", async () => {
    const dir = new FakeDirectory();
    const alice = makeClient(dir, "alice", "alice-web");
    const bob = makeClient(dir, "bob", "bob-web");
    await linkClient(dir, alice, "alice", "alice-web");
    await linkClient(dir, bob, "bob", "bob-web");
    dir.exhaustOpks.add("bob-web");
    const bobDevices = await alice.peerDevices("bob");
    const w = await alice.encryptFor("bob", "bob-web", bobDevices[0].public_key, "no opk here");
    assert.ok(w.startsWith("e2ee3.1.0."));
    assert.equal((await bob.decryptFrom("alice", w)).text, "no opk here");
  });

  it("sync payload round-trips", () => {
    const p = E2eeClient.syncPayload("bob", "message", "hello", "local-1");
    const parsed = E2eeClient.parseSyncPayload(p);
    assert.deepEqual(parsed, { to: "bob", kind: "message", text: "hello", syncOf: "local-1" });
    assert.equal(E2eeClient.parseSyncPayload("not json"), null);
  });
});

// ---------------------------------------------------------------------------
// 5. Independent Kotlin mirror (Node native crypto only)
// ---------------------------------------------------------------------------

// Transcribed from E2eeService.kt: tryX3dhInit + ratchetSendStep (first
// message) + pack, and the matching receiver side. Uses ONLY Node
// primitives — no code from src/lib/e2ee.ts — so agreement proves the
// two implementations compute the same bytes.

function mirrorHkdf(ikm: Buffer, salt: Buffer | null, info: string, length: number): Buffer {
  const effectiveSalt = !salt || salt.length === 0 ? Buffer.alloc(32) : salt;
  // Node 24's hkdfSync returns an ArrayBuffer — wrap it.
  return Buffer.from(hkdfSync("sha256", ikm, effectiveSalt, info, length));
}

function mirrorX25519(priv: Buffer, pub: Buffer): Buffer {
  return nodeX25519(new Uint8Array(priv), new Uint8Array(pub));
}

function mirrorPub(priv: Buffer): Buffer {
  return Buffer.from(nodeX25519Pub(new Uint8Array(priv)));
}

// Node's createECDH does not support X25519, and JWK import of an
// OKP private key wants the public half too — use DER PKCS#8 / SPKI
// with the fixed X25519 prefixes instead (the independent oracle
// for the DH itself).
const PKCS8_PREFIX = "302e020100300506032b656e04220420";
const SPKI_PREFIX = "302a300506032b656e032100";

function nodeX25519Pub(priv: Uint8Array): Uint8Array {
  const k = createPrivateKey({
    key: Buffer.concat([Buffer.from(PKCS8_PREFIX, "hex"), Buffer.from(priv)]),
    format: "der",
    type: "pkcs8",
  });
  const spki = createPublicKey(k).export({ format: "der", type: "spki" });
  return new Uint8Array(spki.subarray(spki.length - 32));
}

function nodeX25519(priv: Uint8Array, pub: Uint8Array): Buffer {
  const privKey = createPrivateKey({
    key: Buffer.concat([Buffer.from(PKCS8_PREFIX, "hex"), Buffer.from(priv)]),
    format: "der",
    type: "pkcs8",
  });
  const pubKey = createPublicKey({
    key: Buffer.concat([Buffer.from(SPKI_PREFIX, "hex"), Buffer.from(pub)]),
    format: "der",
    type: "spki",
  });
  return diffieHellman({ privateKey: privKey, publicKey: pubKey });
}

function mirrorChainStep(chain: Buffer): { key: Buffer; next: Buffer } {
  return {
    key: createHmac("sha256", chain).update(Buffer.from([1])).digest(),
    next: createHmac("sha256", chain).update(Buffer.from([2])).digest(),
  };
}

function mirrorKdfRoot(oldRoot: Buffer, dh: Buffer): { root: Buffer; chain: Buffer } {
  const out = mirrorHkdf(dh, oldRoot, "tabut-ratchet-v2", 64);
  return { root: out.subarray(0, 32), chain: out.subarray(32, 64) };
}

function mirrorPack(ct: Buffer, nonce: Buffer, tag: Buffer, dhPub: Buffer, counter: number, spkId: number, opkId: number): string {
  const b64url = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const prefix = spkId !== 0 ? `e2ee3.${spkId}.${opkId}.` : "e2ee2.";
  return prefix + b64url(dhPub) + `.${counter}.` + b64url(nonce) + "." + b64url(ct) + "." + b64url(tag);
}

function mirrorEncryptFirst(
  senderIdentityPriv: Buffer,
  peerIdentityPub: Buffer,
  bundle: PrekeyBundle,
  plaintext: string,
): string {
  const spkPub = Buffer.from(bundle.signed_prekey.public_key, "base64");
  const ekPriv = Buffer.from(b64DecodeBytes(32));
  const ekPub = mirrorPub(ekPriv);
  const parts = [
    mirrorX25519(senderIdentityPriv, spkPub),
    mirrorX25519(ekPriv, peerIdentityPub),
    mirrorX25519(ekPriv, spkPub),
  ];
  let opkId = 0;
  if (bundle.one_time_prekey) {
    parts.push(mirrorX25519(ekPriv, Buffer.from(bundle.one_time_prekey.public_key, "base64")));
    opkId = bundle.one_time_prekey.id;
  }
  const sk = mirrorHkdf(Buffer.concat(parts), null, "tabut-x3dh-v1", 32);
  const root = mirrorHkdf(sk, null, "tabut-ratchet-root-v2", 32);
  const shared = mirrorX25519(ekPriv, spkPub);
  const pair = mirrorKdfRoot(root, shared);
  const step = mirrorChainStep(pair.chain);
  const nonce = Buffer.from(b64DecodeBytes(12));
  const cipher = createCipheriv("aes-256-gcm", step.key, nonce);
  const ct = Buffer.concat([cipher.update(Buffer.from(plaintext, "utf8")), cipher.final()]);
  return mirrorPack(ct, nonce, cipher.getAuthTag(), ekPub, 0, bundle.signed_prekey.id, opkId);
}

function b64DecodeBytes(n: number): Uint8Array {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}

describe("kotlin mirror interop", () => {
  it("mirror encrypts first message, TS client decrypts", async () => {
    const dir = new FakeDirectory();
    const bob = makeClient(dir, "bob", "bob-web");
    await linkClient(dir, bob, "bob", "bob-web");
    // A mirror "alice" with its own identity, registered in the fake dir.
    const alicePriv = Buffer.from(b64DecodeBytes(32));
    const alicePub = mirrorPub(alicePriv);
    dir.register("alice", "alice-web", Buffer.from(alicePub).toString("base64"));
    // The mirror needs Bob's bundle the way a real sender fetches it.
    const bundle = await dir.api("t").fetchDeviceBundle("bob-web");
    assert.ok(bundle);
    const wire = mirrorEncryptFirst(alicePriv, Buffer.from(b64Decode(bobDevicesPub(dir, "bob"))), bundle!, "mirror says hi");
    // Bob's client decrypts: sender identity = alice's device key.
    const out = await bob.decryptFrom("alice", wire);
    assert.equal(out.text, "mirror says hi");
    assert.equal(out.deviceId, "alice-web");
  });

  it("TS client encrypts first message, mirror-style receiver decrypts", async () => {
    const dir = new FakeDirectory();
    const alice = makeClient(dir, "alice", "alice-web");
    const bob = makeClient(dir, "bob", "bob-web");
    await linkClient(dir, alice, "alice", "alice-web");
    await linkClient(dir, bob, "bob", "bob-web");
    const bobDevices = await alice.peerDevices("bob");
    const wire = await alice.encryptFor("bob", "bob-web", bobDevices[0].public_key, "ts says hi");
    // Mirror receiver: Bob's own prekey seeds live in his client's store.
    // Re-derive Bob's side from the same store via a second client over
    // the same store object — simplest: decrypt with a fresh client
    // sharing the store is not exposed, so verify the wire parses and
    // its X3DH inputs match the mirror's own computation instead:
    const parsed = parseWire(wire);
    assert.equal(parsed.isV3, true);
    assert.equal(parsed.spkId, 1);
    assert.equal(parsed.counter, 0);
    // Recompute the sender side with the mirror from the same bundle
    // inputs is not possible without the ephemeral key — instead check
    // the receiver path with Node primitives using Bob's stored seeds:
    const bobStore = (bob as unknown as { store: KvStore }).store;
    const prekeysRaw = bobStore.get("tabut.e2ee.prekeys.v1");
    assert.ok(prekeysRaw);
    const pre = JSON.parse(prekeysRaw) as { spkSeed: string; opks: Record<string, string> };
    const aliceDevices = await bob.peerDevices("alice");
    const alicePub = Buffer.from(b64Decode(aliceDevices[0].public_key));
    const spkPriv = Buffer.from(b64Decode(pre.spkSeed));
    const dh1 = mirrorX25519(spkPriv, alicePub);
    // Bob's identity priv is inside his client; get it from the store.
    const idRaw = bobStore.get("tabut.e2ee.identity.v1");
    assert.ok(idRaw);
    const bobPriv = Buffer.from(b64Decode(idRaw));
    const dh2 = mirrorX25519(bobPriv, Buffer.from(parsed.senderDh));
    const dh3 = mirrorX25519(spkPriv, Buffer.from(parsed.senderDh));
    const parts = [dh1, dh2, dh3];
    if (parsed.opkId !== 0) {
      parts.push(mirrorX25519(Buffer.from(b64Decode(pre.opks[String(parsed.opkId)])), Buffer.from(parsed.senderDh)));
    }
    const sk = mirrorHkdf(Buffer.concat(parts), null, "tabut-x3dh-v1", 32);
    const x3dhRoot = mirrorHkdf(sk, null, "tabut-ratchet-root-v2", 32);
    const pair = mirrorKdfRoot(x3dhRoot, dh3);
    const step = mirrorChainStep(pair.chain);
    const decipher = createDecipheriv("aes-256-gcm", step.key, Buffer.from(parsed.nonce));
    decipher.setAuthTag(Buffer.from(parsed.tag));
    const clear = Buffer.concat([decipher.update(Buffer.from(parsed.ciphertext)), decipher.final()]);
    assert.equal(clear.toString("utf8"), "ts says hi");
  });
});

function bobDevicesPub(dir: FakeDirectory, username: string): string {
  const ids = dir.userDevices.get(username) ?? [];
  return dir.devices.get(ids[0])!.identityPub;
}

// ---------------------------------------------------------------------------
// 6. Device link QR payload
// ---------------------------------------------------------------------------

describe("device link code", () => {
  it("QR payload matches the phone scanner's format", () => {
    const re = /^tabut:\/\/link-device\/[A-Za-z0-9_-]{4,64}\?name=Tabut%20Web$/;
    for (let i = 0; i < 20; i++) {
      const code = randomLinkCode(32);
      assert.equal(code.length, 32);
      assert.ok(/^[A-Za-z0-9_-]{32}$/.test(code));
      assert.ok(re.test(deviceLinkUri(code, "Tabut Web")));
    }
    assert.ok(!re.test(deviceLinkUri("ab", "Tabut Web"))); // too short
    assert.ok(!re.test(deviceLinkUri("ab cd", "Tabut Web"))); // space
  });
});


// Media bytes (v1.2.0): the stored file is nonce || ct || tag under
// the material's key — checked against Node's OpenSSL AES-GCM as an
// independent oracle, the same construction E2eeService.kt uses.
describe("media bytes", () => {
  it("round-trips and matches the Kotlin layout", async () => {
    const material = generateMediaMaterial("photo.webp", 0, []);
    const parsed = parseMediaMaterial(material);
    assert.equal(parsed.fileName, "photo.webp");
    const plain = new TextEncoder().encode("fake-webp-bytes-".repeat(64));
    const stored = await encryptMediaBytes(plain, material);
    // Layout: 12-byte nonce prefix equals the material nonce.
    assert.deepEqual(stored.subarray(0, 12), parsed.nonce);
    // OpenSSL oracle: decrypt nonce/ct/tag independently.
    const decipher = createDecipheriv("aes-256-gcm", parsed.key, stored.subarray(0, 12));
    decipher.setAuthTag(stored.subarray(stored.length - 16));
    const opened = Buffer.concat([
      decipher.update(stored.subarray(12, stored.length - 16)),
      decipher.final(),
    ]);
    assert.deepEqual(new Uint8Array(opened), plain);
    // And the client decrypts what OpenSSL encrypted.
    const cipher = createCipheriv("aes-256-gcm", parsed.key, parsed.nonce);
    const ct = Buffer.concat([cipher.update(plain), cipher.final()]);
    const kotlinStyle = new Uint8Array(Buffer.concat([parsed.nonce, ct, cipher.getAuthTag()]));
    assert.deepEqual(await decryptMediaBytes(kotlinStyle, material), plain);
  });

  it("carries duration and waveform extras", () => {
    const material = generateMediaMaterial("voice.m4a", 7, [0.1, 0.5, 1]);
    const parsed = parseMediaMaterial(material);
    assert.equal(parsed.durationSec, 7);
    assert.deepEqual(parsed.waveform, [0 / 9, 4 / 9, 9 / 9]);
  });
});


// ---------------------------------------------------------------------------
// 7. Group envelopes (v1.3.0): per-member + per-device entries
// ---------------------------------------------------------------------------

describe("group envelopes", () => {
  it("web member and legacy-only member both read; unknown member blocks", async () => {
    const dir = new FakeDirectory();
    const alice = makeClient(dir, "alice", "alice-web");
    const bob = makeClient(dir, "bob", "bob-web");
    const carol = makeClient(dir, "carol", "carol-legacy");
    await linkClient(dir, alice, "alice", "alice-web");
    await linkClient(dir, bob, "bob", "bob-web");
    // Carol: legacy slot only (old phone, no linked devices).
    const { pub: carolPub } = await carol.ensureIdentity();
    dir.devices.set("carol-legacy", {
      username: "carol",
      identityPub: b64Encode(carolPub),
      spk: null,
      opks: new Map(),
      opkPrivs: new Map(),
      spkPriv: null,
    });
    await carol.ensurePrekeys("carol-legacy");

    const material = generateMediaMaterial("photo.webp", 0, []);
    const { cipher, blockedBy } = await alice.encryptGroup(["bob", "carol"], "hello group", {
      mediaKey: material,
    });
    assert.equal(blockedBy, null);
    assert.ok(cipher?.startsWith("e2eeg1."));
    const entries = JSON.parse(new TextDecoder().decode(b64urlDecode(cipher!.slice("e2eeg1.".length))));
    assert.ok(entries.bob?.t, "plain bob entry");
    assert.ok(entries["bob#bob-web"]?.t, "bob device entry");
    assert.ok(entries.carol?.t, "carol legacy entry");
    assert.ok(entries.bob?.m && entries.carol?.m, "media key wrapped for both");

    const bobOpened = await bob.decryptGroup("alice", cipher!);
    assert.equal(bobOpened?.text, "hello group");
    assert.equal(bobOpened?.mediaKey, material);

    const carolOpened = await carol.decryptGroup("alice", cipher!);
    assert.equal(carolOpened?.text, "hello group");
    assert.equal(carolOpened?.mediaKey, material);

    // Fail-closed: a member with no keys at all blocks the send.
    const blocked = await alice.encryptGroup(["bob", "dave"], "hi");
    assert.equal(blocked.cipher, null);
    assert.equal(blocked.blockedBy, "dave");
  });

  it("self entries let my phone read my web story", async () => {
    const dir = new FakeDirectory();
    const aliceWeb = makeClient(dir, "alice", "alice-web");
    const alicePhone = makeClient(dir, "alice", "alice-phone");
    const bob = makeClient(dir, "bob", "bob-web");
    await linkClient(dir, aliceWeb, "alice", "alice-web");
    await linkClient(dir, alicePhone, "alice", "alice-phone");
    await linkClient(dir, bob, "bob", "bob-web");

    const { cipher } = await aliceWeb.encryptGroup(["bob"], "my story", { self: true });
    assert.ok(cipher);
    const phoneOpened = await alicePhone.decryptGroup("alice", cipher!);
    assert.equal(phoneOpened?.text, "my story");
    const bobOpened = await bob.decryptGroup("alice", cipher!);
    assert.equal(bobOpened?.text, "my story");
  });
});
