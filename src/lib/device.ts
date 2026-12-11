// Which APK fits this phone? (v1.4.26)
//
// The real dividing line is not RAM, it is whether the phone's
// Android is 64-bit or 32-bit: the arm64-v8a APK simply does not
// install on a 32-bit system, while the armeabi-v7a APK installs
// on both. Low-RAM phones are exactly the ones that ship a
// 32-bit system (Android Go class), which is why "under 8 GB"
// looked like the rule in on-phone tests. On a 64-bit phone with
// very little RAM (2 GB bucket) the lighter 32-bit build is
// still the safer pick — the 64-bit build is heavier and was
// seen to crash/lag there.
//
// Signals, best first (all Chromium-only; Firefox/Safari expose
// none of them):
//   1. UA Client Hints high-entropy values: bitness "32"/"64"
//      and architecture "arm" — the install-compatibility truth.
//   2. navigator.deviceMemory: a coarse RAM bucket (Android:
//      1/2/4/8, rounded down to a power of two, clamped).
//   3. The UA string (reduced UAs rarely carry an ABI token).
//
// When nothing is known on an Android browser, universal is
// picked: it installs on every phone, at the cost of size.
// On non-Android browsers (desktop, iOS) there is no phone to
// detect, so arm64-v8a (most phones today) is the default and
// the pill captions guide a manual choice.

export type PhoneAbi = "arm64-v8a" | "armeabi-v7a" | "universal";

export interface PhonePick {
  abi: PhoneAbi;
  /** true when the pick came from this device's own signals. */
  detected: boolean;
}

interface UaDataLike {
  platform?: string;
  mobile?: boolean;
  getHighEntropyValues?: (hints: string[]) => Promise<Record<string, string>>;
}

export async function detectPhoneAbi(): Promise<PhonePick> {
  const nav = navigator as Navigator & {
    userAgentData?: UaDataLike;
    deviceMemory?: number;
  };
  const ua = nav.userAgent ?? "";
  const uaData = nav.userAgentData;
  const isAndroid =
    uaData?.platform === "Android" || /Android/i.test(ua);
  if (!isAndroid) return { abi: "arm64-v8a", detected: false };

  let bitness = "";
  try {
    const high = await uaData?.getHighEntropyValues?.(["bitness", "architecture", "model"]);
    bitness = high?.bitness ?? "";
  } catch {
    bitness = "";
  }
  if (!bitness && /arm64|aarch64/i.test(ua)) bitness = "64";

  const mem = typeof nav.deviceMemory === "number" ? nav.deviceMemory : null;

  if (bitness === "32") return { abi: "armeabi-v7a", detected: true };
  if (bitness === "64") {
    // 64-bit phone, very low RAM: the lighter 32-bit build.
    if (mem !== null && mem <= 2) return { abi: "armeabi-v7a", detected: true };
    return { abi: "arm64-v8a", detected: true };
  }
  // No bitness signal (Firefox, older WebViews): RAM bucket is
  // the fallback. <=2 GB phones are the 32-bit-system class and
  // the v7a build installs on 64-bit systems too, so it is the
  // safe pick; >=4 GB buckets are 64-bit Android in practice.
  if (mem !== null && mem <= 2) return { abi: "armeabi-v7a", detected: true };
  if (mem !== null && mem >= 4) return { abi: "arm64-v8a", detected: true };
  // Android, but the browser tells us nothing: universal always
  // installs.
  return { abi: "universal", detected: true };
}
