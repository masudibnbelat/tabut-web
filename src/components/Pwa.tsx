"use client";

// PWA install support (v1.4.46): Tabut Web installs as a
// standalone app from Chrome/Edge (and Android browsers),
// like WhatsApp Web. This file registers the service worker
// and captures the browser's install prompt so the landing
// page and the home user menu can offer an "Install app"
// button. Firefox desktop has no install prompt — the button
// simply never appears there; iOS Safari gets a hint instead.

import { useEffect, useState } from "react";
import { Download } from "lucide-react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

// The prompt event fires once, early; keep it module-level so
// any button mounted later can still use it.
let deferredPrompt: InstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((fn) => fn());
}

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIos(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

/** macOS Safari has no install prompt either, but File →
 *  Add to Dock turns the site into a standalone app using
 *  the same manifest + icons. */
function isMacSafari(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  return /macintosh/i.test(ua) && /safari/i.test(ua) && !/chrome|chromium|edg\//i.test(ua);
}

function safariHint(): string | null {
  if (isIos()) return "Tap the Share button in Safari, then “Add to Home Screen”.";
  if (isMacSafari()) return "In Safari, choose File → Add to Dock to install Tabut as an app.";
  return null;
}

export function PwaSetup() {
  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      deferredPrompt = e as InstallPromptEvent;
      notify();
    };
    const onInstalled = () => {
      installed = true;
      deferredPrompt = null;
      notify();
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Installability is a bonus; the app works without it.
      });
    }
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);
  return null;
}

function useInstallState() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const fn = () => setTick((t) => t + 1);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);
  return {
    canInstall: deferredPrompt !== null && !installed && !isStandalone(),
    hint: !installed && !isStandalone() ? safariHint() : null,
  };
}

async function runInstall() {
  if (!deferredPrompt) return;
  const prompt = deferredPrompt;
  deferredPrompt = null;
  notify();
  try {
    await prompt.prompt();
    await prompt.userChoice;
  } catch {
    // Dismissed or unavailable — nothing to do.
  }
}

/** Pill button for the landing header; renders nothing when
 *  the browser offers no install (already installed, Firefox
 *  desktop, or criteria not met yet). On iOS it shows the
 *  Add to Home Screen hint. */
export function InstallAppButton() {
  const { canInstall, hint } = useInstallState();
  const [showHint, setShowHint] = useState(false);
  if (!canInstall && !hint) return null;
  return (
    <span className="relative">
      <button
        type="button"
        onClick={() => (canInstall ? void runInstall() : setShowHint((v) => !v))}
        className="flex items-center gap-2 rounded-full bg-brand px-3.5 py-1.5 text-caption font-semibold text-white"
      >
        <Download size={15} />
        Install app
      </button>
      {showHint && (
        <span className="absolute top-full right-0 z-40 mt-2 block w-56 rounded-[14px] border border-line bg-card px-3.5 py-2.5 text-caption leading-relaxed text-muted shadow-xl">
          {hint}
        </span>
      )}
    </span>
  );
}

/** Menu row for the home user menu; same visibility rules. */
export function InstallAppMenuItem({ onDone }: { onDone: () => void }) {
  const { canInstall, hint } = useInstallState();
  const [showHint, setShowHint] = useState(false);
  if (!canInstall && !hint) return null;
  return (
    <>
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          if (canInstall) {
            onDone();
            void runInstall();
          } else {
            setShowHint((v) => !v);
          }
        }}
        className="flex w-full items-center gap-3 px-4 py-3 text-left text-body hover:bg-hover"
      >
        <Download size={20} className="shrink-0 text-muted" />
        Install app
      </button>
      {showHint && (
        <span className="block px-4 pb-3 text-caption leading-relaxed text-muted">
          {hint}
        </span>
      )}
    </>
  );
}
