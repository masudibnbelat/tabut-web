// Landing page (v1.4.35) — two cards, one screen.
// Left: Download Tabut (icon, APK choice, download button).
// Right: QR link code on top, login form below it.
// Mobile stacks download first, QR + login second.
// Every colour comes from the CSS variables in globals.css
// (bg-panel, bg-card, text-muted, border-line, bg-brand…).
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import {
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Loader2,
  MessageCircle,
  Moon,
  QrCode,
  RefreshCw,
  Smartphone,
  Sun,
  XCircle,
} from "lucide-react";
import QRCode from "qrcode";
import {
  ApiError,
  deviceLinkUri,
  getHealth,
  linkStart,
  linkStatus,
  loadSession,
  passwordError,
  recoveryWordsStatus,
  saveSession,
  userExists,
  userForm,
  usernameError,
  type HealthRes,
} from "@/lib/tabut";
import { createServerE2eeApi, E2eeClient, localStorageStore } from "@/lib/e2ee";
import {
  fetchLatestRelease,
  formatMB,
  RELEASES_PAGE_URL,
  type ApkAsset,
  type LatestRelease,
} from "@/lib/github";
import { PrimaryButton, Spinner } from "@/components/ui";
import { InstallAppButton } from "@/components/Pwa";
import { RecoveryWordsForm } from "@/components/RecoveryWordsGate";
import { detectPhoneAbi, type PhonePick } from "@/lib/device";

const ABI_ORDER = ["arm64-v8a", "armeabi-v7a", "universal"];
const ABI_CAPTION: Record<string, string> = {
  "arm64-v8a": "New phones",
  "armeabi-v7a": "Older & low-RAM phones",
  universal: "Works on every phone",
};
const ABI_SEGMENT: Record<string, string> = {
  "arm64-v8a": "New phone",
  "armeabi-v7a": "Old phone",
  universal: "All phones",
};
const RELEASE_CACHE_KEY = "tabut-web-release";

function readCachedRelease(): { release: LatestRelease; fresh: boolean } | null {
  try {
    const raw = localStorage.getItem(RELEASE_CACHE_KEY);
    if (!raw) return null;
    const { release } = JSON.parse(raw) as { at: number; release: LatestRelease };
    // The cache only paints the card instantly; the live
    // lookup always runs behind it (v1.4.24), so a new
    // release replaces the cached one on the same visit.
    return { release, fresh: false };
  } catch {
    return null;
  }
}

export default function LandingPage() {
  const router = useRouter();
  const [theme, setTheme] = useState<"light" | "dark">("dark");
  const [health, setHealth] = useState<HealthRes | null>(null);
  const [healthError, setHealthError] = useState(false);
  const [healthWaking, setHealthWaking] = useState(true);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [checking, setChecking] = useState(false);
  // Recovery words step (v1.4.47): set after login/signup when
  // the account has none; the form replaces QR + login until
  // saved. Token of the just-signed-in account.
  const [pendingRecoveryToken, setPendingRecoveryToken] = useState<string | null>(null);
  const [exists, setExists] = useState<boolean | null>(null);

  const [qrUrl, setQrUrl] = useState("");
  const [qrError, setQrError] = useState(false);
  const [qrAttempt, setQrAttempt] = useState(0);

  const [release, setRelease] = useState<LatestRelease | null>(null);
  const [releaseError, setReleaseError] = useState(false);
  const [releaseBusy, setReleaseBusy] = useState(true);
  const [selectedApk, setSelectedApk] = useState<ApkAsset | null>(null);
  const [phonePick, setPhonePick] = useState<PhonePick | null>(null);
  const apkTouched = useRef(false);
  const releaseAlive = useRef(true);

  // Pick the APK that fits this phone (v1.4.26): 32-bit systems
  // and very-low-RAM phones get armeabi-v7a, 64-bit phones get
  // arm64-v8a, an Android browser that reveals nothing gets
  // universal. A manual tap always wins over the auto-pick.
  useEffect(() => {
    let alive = true;
    void detectPhoneAbi().then((pick) => {
      if (alive) setPhonePick(pick);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!release || !phonePick || apkTouched.current) return;
    const picked = release.assets.find((a) => a.abi === phonePick.abi);
    if (picked) setSelectedApk(picked);
  }, [release, phonePick]);

  useEffect(() => {
    let alive = true;
    const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    (async () => {
      // Keep retrying until the server answers (v1.4.30): a
      // Render cold start can outlast a fixed retry burst, and
      // the footer must heal itself instead of staying on
      // "Server unreachable" while the QR already works. Once
      // online, recheck every minute.
      let failures = 0;
      while (alive) {
        try {
          const h = await getHealth();
          if (!alive) return;
          setHealth(h);
          setHealthError(false);
          setHealthWaking(false);
          failures = 0;
          await wait(60000);
        } catch {
          failures++;
          // Stay on "Waking server…" through a normal cold
          // start (~1 min of retries) before calling it
          // unreachable (v1.4.30); retries continue either way.
          if (failures >= 20 && alive) {
            setHealthError(true);
            setHealthWaking(false);
          }
          // Retry every 3s while waking (v1.4.35) so the
          // footer flips to online within seconds of the
          // server answering, not up to 15s later.
          await wait(3000);
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  // Real link QR (server 1.5.4): this browser offers itself as a
  // device before login; scanning with the phone and tapping
  // Link signs this browser in and lands it in /home. The code
  // lives 10 minutes (server 1.5.7) — on expiry a fresh QR is
  // drawn silently. Start failures back off (5s doubling to
  // 60s): hammering /link/start every 4s once burned the
  // server's hourly link budget and kept the QR dead (v1.4.30).
  useEffect(() => {
    if (pendingRecoveryToken) return; // recovery step owns the card
    if (loadSession()) {
      router.replace("/home");
      return;
    }
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const wait = (ms: number) =>
      new Promise<void>((r) => {
        timer = setTimeout(r, ms);
      });
    const client = new E2eeClient({
      store: localStorageStore(),
      api: createServerE2eeApi(""),
      myUsername: () => null,
    });
    // The QR shows on large screens only (desktop/laptop,
    // >=1024px): a phone or tablet visitor cannot scan its own
    // screen, so on small screens the QR block is hidden and
    // no link code is requested at all (v1.4.30).
    const largeScreen = window.matchMedia("(min-width: 1024px)");
    const run = async () => {
      let backoffMs = 5000;
      while (alive) {
        if (!largeScreen.matches) {
          await wait(2000);
          continue;
        }
        try {
          const prep = await client.prepareQrLink();
          let started;
          try {
            started = await linkStart({
              device_id: prep.deviceId,
              name: "Tabut Web",
              platform: "web",
              public_key: prep.publicKeyB64,
            });
          } catch (e) {
            if (e instanceof ApiError && e.status === 409) {
              // Stored device belongs to another account: start
              // over with a fresh identity and retry at once.
              client.resetLocalIdentity();
              continue;
            }
            throw e;
          }
          if (!alive) return;
          // The link code came from the server, so it is awake
          // (v1.4.35): say so in the footer at once instead of
          // leaving "Waking server…" under a working QR while
          // the health loop catches up. The next health answer
          // fills in the version.
          setHealth((h) => h ?? { status: "ok", version: "" });
          setHealthError(false);
          setHealthWaking(false);
          const url = await QRCode.toDataURL(
            deviceLinkUri(prep.deviceId, "Tabut Web", started.code),
            { width: 640, margin: 1, color: { dark: "#111111", light: "#ffffff" } },
          );
          if (!alive) return;
          backoffMs = 5000;
          setQrUrl(url);
          setQrError(false);
          let refresh = false;
          while (alive && !refresh) {
            await wait(2000);
            if (!alive) return;
            if (!largeScreen.matches) {
              refresh = true; // window shrank: stop polling, outer loop idles
              break;
            }
            try {
              const st = await linkStatus(started.code);
              if (st.status === "approved") {
                client.setDeviceRecord({ device_id: st.device_id, approved: true });
                saveSession({
                  token: st.token,
                  username: st.username,
                  user_id: st.user_id,
                  expires_at: st.expires_at,
                });
                router.push("/home");
                return;
              }
            } catch (e) {
              if (e instanceof ApiError && (e.status === 410 || e.status === 404)) {
                refresh = true; // expired or replaced: draw a fresh QR
              }
              // Any other failure is a network blip: keep polling.
            }
          }
        } catch {
          if (!alive) return;
          setQrError(true);
          await wait(backoffMs);
          backoffMs = Math.min(backoffMs * 2, 60000);
        }
      }
    };
    void run();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [router, qrAttempt, pendingRecoveryToken]);

  const loadRelease = useCallback(async () => {
    setReleaseBusy(true);
    const cached = readCachedRelease();
    if (cached && releaseAlive.current) {
      setRelease(cached.release);
      setSelectedApk(cached.release.recommended);
      setReleaseError(false);
      if (cached.fresh) {
        setReleaseBusy(false);
        return;
      }
    }
    try {
      const r = await fetchLatestRelease();
      if (!releaseAlive.current) return;
      setRelease(r);
      setSelectedApk(r.recommended);
      setReleaseError(false);
      try {
        localStorage.setItem(RELEASE_CACHE_KEY, JSON.stringify({ at: Date.now(), release: r }));
      } catch {
        // cache is best-effort
      }
    } catch {
      if (releaseAlive.current && !cached) setReleaseError(true);
    } finally {
      if (releaseAlive.current) setReleaseBusy(false);
    }
  }, []);

  useEffect(() => {
    releaseAlive.current = true;
    void loadRelease();
    return () => {
      releaseAlive.current = false;
    };
  }, [loadRelease]);

  useEffect(() => {
    const name = username.trim();
    if (usernameError(name) !== null) {
      setExists(null);
      setChecking(false);
      return;
    }
    setChecking(true);
    const t = window.setTimeout(() => {
      userExists(name)
        .then((v) => setExists(v))
        .catch(() => setExists(null))
        .finally(() => setChecking(false));
    }, 600);
    return () => window.clearTimeout(t);
  }, [username]);

  async function handleContinue(e: React.FormEvent) {
    e.preventDefault();
    setLoginError("");
    const validation = usernameError(username) ?? passwordError(password);
    if (validation !== null) {
      setLoginError(validation);
      return;
    }
    setLoginBusy(true);
    try {
      // The free server sleeps when idle and can take ~a minute
      // to wake (v1.4.31): a network failure here is usually
      // that wake-up, not a wrong password — keep retrying for
      // up to ~75s instead of failing at once with a server
      // error. A real answer (wrong password, rate limit) is
      // shown immediately, never retried.
      let res;
      for (let attempt = 0; ; attempt++) {
        try {
          res = await userForm(username.trim(), password);
          break;
        } catch (err) {
          const waking =
            err instanceof ApiError &&
            (err.status === 0 || err.status === 502 || err.status === 503 || err.status === 504);
          if (!waking || attempt >= 10) throw err;
          setLoginError("Server is waking up — retrying…");
          await new Promise((r) => setTimeout(r, attempt < 2 ? 3000 : 8000));
        }
      }
      setLoginError("");
      saveSession({
        token: res.token,
        username: res.username,
        user_id: res.user_id,
        expires_at: res.expires_at,
      });
      // Recovery words (v1.4.47): new and existing accounts
      // alike — if none are set, they are set here, before
      // /home, with the password just typed. A failed status
      // check must not trap the user: /home re-checks once,
      // and the next login asks again.
      try {
        const wordsSet = await recoveryWordsStatus(res.token);
        if (!wordsSet) {
          setPendingRecoveryToken(res.token);
          return;
        }
      } catch {
        // fall through to /home
      }
      router.push("/home");
    } catch (err) {
      setLoginError(
        err instanceof ApiError ? err.message : "Login failed. Check your connection and try again.",
      );
    } finally {
      setLoginBusy(false);
    }
  }

  const assets = release
    ? [...release.assets].sort((a, b) => ABI_ORDER.indexOf(a.abi) - ABI_ORDER.indexOf(b.abi))
    : [];

  return (
    <div className="flex min-h-screen flex-col bg-bg text-ink">
      <header className="flex h-12 items-center gap-2.5 px-[5%] [@media(min-height:821px)]:h-14">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand text-white">
          <MessageCircle size={19} />
        </span>
        <span className="text-body font-bold">Tabut Web</span>
        <span className="flex-1" />
        <InstallAppButton />
        <button
          type="button"
          onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
          className="flex items-center gap-2 rounded-full border border-line bg-panel px-3.5 py-1.5 text-caption font-semibold text-muted"
        >
          {theme === "light" ? <Moon size={15} /> : <Sun size={15} />}
          {theme === "light" ? "Dark" : "Light"}
        </button>
      </header>

      <main className="mx-auto flex w-full max-w-[1040px] flex-1 items-center px-4 py-3 sm:px-6 [@media(min-height:821px)]:py-6">
        <div className="grid w-full grid-cols-1 items-stretch gap-5 md:grid-cols-2">
          {/* Left: Download Tabut */}
          <motion.section
            className="flex flex-col items-center justify-center rounded-[28px] border border-line bg-card px-6 py-6 text-center shadow-xl sm:px-10 [@media(min-height:821px)]:py-10"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25 }}
          >
            <span className="flex h-16 w-16 items-center justify-center rounded-[22px] bg-brand text-white shadow-lg [@media(min-height:821px)]:h-[72px] [@media(min-height:821px)]:w-[72px]">
              <Smartphone size={36} />
            </span>
            <h1 className="mt-5 text-headline font-bold whitespace-nowrap">
              Download and Install Tabut <span className="text-brand">APK</span>
            </h1>
            {release && <p className="mt-1.5 text-caption text-muted">Tabut for Android · v{release.version}</p>}

            <div className="mt-6 w-full max-w-[340px]">
              {releaseBusy && !release && <Spinner label="Checking GitHub…" />}

              {releaseError && !release && (
                <div className="text-caption leading-relaxed text-muted">
                  Could not check GitHub just now.
                  <div className="mt-3 flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => void loadRelease()}
                      className="flex items-center gap-1.5 rounded-full bg-brand px-3.5 py-1.5 font-semibold text-white"
                    >
                      <RefreshCw size={14} /> Try again
                    </button>
                    <a
                      href={RELEASES_PAGE_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-full border border-line px-3.5 py-1.5 font-semibold text-brand"
                    >
                      Releases page
                    </a>
                  </div>
                </div>
              )}

              {assets.length > 0 && (
                <>
                  <div
                    className="mt-3 flex rounded-full border border-line bg-surface p-1"
                    role="radiogroup"
                    aria-label="Choose APK"
                  >
                    {assets.map((a) => {
                      const selected = selectedApk?.name === a.name;
                      const recommended = phonePick?.detected && phonePick.abi === a.abi;
                      return (
                        <button
                          key={a.name}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          aria-label={`${a.abi} — ${ABI_CAPTION[a.abi] ?? a.label}`}
                          onClick={() => {
                            apkTouched.current = true;
                            setSelectedApk(a);
                          }}
                          className={`relative flex-1 rounded-full py-2.5 text-caption font-semibold whitespace-nowrap transition-colors ${
                            selected ? "bg-brand text-white shadow" : "text-muted hover:bg-hover"
                          }`}
                        >
                          {recommended && (
                            <span className="absolute -top-2 left-1/2 -translate-x-1/2 rounded-full bg-success px-1 py-[2px] text-[10px] leading-none font-bold whitespace-nowrap text-white">
                              Recommended
                            </span>
                          )}
                          {ABI_SEGMENT[a.abi] ?? a.abi}
                        </button>
                      );
                    })}
                  </div>
                  {selectedApk && (
                    <p className="mt-2.5 mb-3 text-caption text-muted">
                      {selectedApk.abi} · {ABI_CAPTION[selectedApk.abi] ?? selectedApk.label}
                    </p>
                  )}
                  <PrimaryButton
                    onClick={() => {
                      if (selectedApk) window.location.href = selectedApk.url;
                    }}
                    disabled={!selectedApk}
                    className="w-full"
                  >
                    <Download size={19} />
                    {selectedApk ? `Download · ${formatMB(selectedApk.size)}` : "Download"}
                  </PrimaryButton>
                </>
              )}
            </div>
          </motion.section>

          {/* Right: QR code on top (large screens only), login form below */}
          <motion.section
            className="flex flex-col rounded-[28px] border border-line bg-panel px-6 py-5 shadow-xl sm:px-8 [@media(min-height:821px)]:py-8"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: 0.05 }}
          >
            {pendingRecoveryToken ? (
              <div className="flex flex-1 flex-col justify-center">
                <RecoveryWordsForm
                  token={pendingRecoveryToken}
                  knownPassword={password}
                  onDone={() => router.push("/home")}
                />
              </div>
            ) : (
              <>
            <div className="hidden lg:flex lg:flex-col lg:items-center">
              <h2 className="text-center text-headline font-bold">Scan Now</h2>
              <div className="mt-3 flex aspect-square w-[min(300px,78vw,30vh)] items-center justify-center overflow-hidden rounded-[20px] bg-white p-2">
                {qrUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={qrUrl} alt="Tabut link QR code" className="h-full w-full" />
                ) : qrError ? (
                  <div className="flex flex-col items-center gap-3">
                    <QrCode size={56} className="text-muted" />
                    <button
                      type="button"
                      onClick={() => setQrAttempt((a) => a + 1)}
                      className="flex items-center gap-1.5 rounded-full bg-brand px-3.5 py-1.5 text-caption font-semibold text-white"
                    >
                      <RefreshCw size={14} /> Try again
                    </button>
                  </div>
                ) : (
                  <Loader2 size={40} className="animate-spin text-muted" />
                )}
              </div>
            </div>

            <div className="lg:mt-3 lg:border-t lg:border-line lg:pt-3 lg:[@media(min-height:821px)]:mt-6 lg:[@media(min-height:821px)]:pt-5">
              <h3 className="mb-3 text-center text-headline font-bold">Log in</h3>
              <form onSubmit={handleContinue}>
              <div className="relative mb-2.5">
                <input
                  className="w-full rounded-[14px] border border-line bg-surface px-4 py-3 pr-11 text-body outline-none focus:border-brand"
                  placeholder="Username"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/ /g, ""))}
                />
                <span className="absolute top-1/2 right-3.5 -translate-y-1/2">
                  {checking ? (
                    <Loader2 size={20} className="animate-spin text-muted" />
                  ) : exists === true ? (
                    <XCircle size={20} className="text-danger" />
                  ) : exists === false ? (
                    <CheckCircle2 size={20} className="text-success" />
                  ) : null}
                </span>
              </div>
              {exists !== null && (
                <p className={`mb-2.5 text-caption ${exists ? "text-danger" : "text-success"}`}>
                  {exists ? "Already registered" : "New account will be created"}
                </p>
              )}
              <div className="relative mb-3">
                <input
                  className="w-full rounded-[14px] border border-line bg-surface px-4 py-3 pr-11 text-body outline-none focus:border-brand"
                  type={showPassword ? "text" : "password"}
                  placeholder="Password (digits only)"
                  autoComplete="current-password"
                  inputMode="numeric"
                  value={password}
                  onChange={(e) => setPassword(e.target.value.replace(/\D/g, ""))}
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute top-1/2 right-3.5 -translate-y-1/2 text-muted"
                >
                  {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              </div>
              {loginError && (
                <div className="mb-3 rounded-[14px] bg-dangerbg p-3 text-caption leading-relaxed text-danger">
                  {loginError}
                </div>
              )}
              <PrimaryButton type="submit" disabled={loginBusy} className="w-full">
                {loginBusy ? "Continuing…" : "Continue"}
              </PrimaryButton>
              </form>
            </div>
              </>
            )}
          </motion.section>
        </div>
      </main>

      <footer className="px-[5%] pb-3 text-center text-micro text-faint [@media(min-height:821px)]:pb-5">
        {health ? (
          <span>
            <span className="font-bold text-success">●</span> Server online
            {health.version ? ` · v${health.version}` : ""} · Tabut Web v1.4.47
          </span>
        ) : healthError ? (
          <span>
            <span className="font-bold text-danger">●</span> Server unreachable · Tabut Web v1.4.47
          </span>
        ) : healthWaking ? (
          <span>
            <span className="font-bold text-warntext">●</span> Waking server… · Tabut Web v1.4.47
          </span>
        ) : (
          <span>Tabut Web v1.4.47</span>
        )}
      </footer>
    </div>
  );
}
