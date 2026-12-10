// Latest Tabut Android release — no hardcoded version.
// The landing page asks the Tabut server first (GET /app/latest: the
// server caches GitHub's answer for an hour, so visitors never hit
// GitHub's per-IP rate limit), and falls back to the GitHub API
// directly when the server cannot answer.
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

async function fetchReleaseJson(): Promise<unknown> {
  // Tabut server first: one cached GitHub answer for everyone.
  try {
    const res = await fetch(`${API_URL}/app/latest`);
    if (res.ok) return await res.json();
  } catch {
    // server unreachable — fall through to GitHub
  }
  const res = await fetch(RELEASES_API_URL, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!res.ok) throw new Error(`GitHub releases API: ${res.status}`);
  return await res.json();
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
