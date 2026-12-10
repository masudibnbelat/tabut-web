// Latest Tabut Android release — no hardcoded version.
// The landing page asks BOTH the Tabut server (GET /app/latest) and
// the GitHub API, and shows whichever reports the NEWER version
// (v1.4.24): the server's cached answer can go stale when its own
// GitHub fetch is rate-limited, and the card must always show the
// latest release.
"use client";

import { API_URL } from "@/lib/tabut";

export const REPO = "masudibnbelat/tabut";
export const RELEASES_API_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
export const RELEASES_PAGE_URL = `https://github.com/${REPO}/releases/latest`;

export type ApkAsset = {
  name: string;
  size: number;
  url: string;
  abi: string;
  label: string;
};

export type LatestRelease = {
  tag: string;
  version: string;
  assets: ApkAsset[];
  recommended: ApkAsset | null;
  pageUrl: string;
};

function abiOf(name: string): { abi: string; label: string } {
  if (name.includes("arm64")) return { abi: "arm64-v8a", label: "arm64 — most phones" };
  if (name.includes("armeabi")) return { abi: "armeabi-v7a", label: "armeabi-v7a — older phones" };
  if (name.includes("universal")) return { abi: "universal", label: "universal — all phones" };
  return { abi: "apk", label: "Android APK" };
}

export function formatMB(bytes: number): string {
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

function versionKey(tag: string): number[] {
  return tag
    .replace(/^v/, "")
    .split(/[^0-9]+/)
    .filter(Boolean)
    .map((n) => parseInt(n, 10) || 0);
}

function isNewerTag(a: string, b: string): boolean {
  const ka = versionKey(a);
  const kb = versionKey(b);
  for (let i = 0; i < Math.max(ka.length, kb.length); i++) {
    const d = (ka[i] ?? 0) - (kb[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  return false;
}

async function fetchReleaseJson(): Promise<unknown> {
  // Ask both sources in parallel; the newer tag wins, so a stale
  // server cache can never hide a fresh release.
  const fromServer = (async (): Promise<unknown> => {
    const res = await fetch(`${API_URL}/app/latest`);
    if (!res.ok) throw new Error(`server /app/latest: ${res.status}`);
    return await res.json();
  })();
  const fromGithub = (async (): Promise<unknown> => {
    const res = await fetch(RELEASES_API_URL, {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!res.ok) throw new Error(`GitHub releases API: ${res.status}`);
    return await res.json();
  })();
  const [server, github] = await Promise.allSettled([fromServer, fromGithub]);
  const ok = [server, github].filter(
    (r): r is PromiseFulfilledResult<unknown> => r.status === "fulfilled",
  );
  if (!ok.length) {
    throw server.status === "rejected" ? server.reason : new Error("release lookup failed");
  }
  const tagOf = (v: unknown) =>
    typeof (v as { tag_name?: unknown })?.tag_name === "string"
      ? ((v as { tag_name: string }).tag_name)
      : "";
  return ok.reduce((best, r) => (isNewerTag(tagOf(r.value), tagOf(best.value)) ? r : best)).value;
}

export async function fetchLatestRelease(): Promise<LatestRelease> {
  const data = (await fetchReleaseJson()) as {
    assets?: unknown;
    tag_name?: unknown;
  };
  const assets: ApkAsset[] = (Array.isArray(data.assets) ? data.assets : [])
    .filter((a: { name?: string }) => typeof a?.name === "string" && a.name.endsWith(".apk"))
    .map((a: { name: string; size: number; browser_download_url: string }) => {
      const { abi, label } = abiOf(a.name);
      return { name: a.name, size: a.size, url: a.browser_download_url, abi, label };
    });
  const recommended =
    assets.find((a) => a.abi === "arm64-v8a") ??
    assets.find((a) => a.abi === "universal") ??
    assets[0] ??
    null;
  const tag = typeof data.tag_name === "string" ? data.tag_name : "";
  return {
    tag,
    version: tag.replace(/^v/, ""),
    assets,
    recommended,
    pageUrl: RELEASES_PAGE_URL,
  };
}
