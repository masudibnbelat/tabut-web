"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { motion } from "motion/react";
import { ArrowLeft, QrCode, Smartphone } from "lucide-react";
import Link from "next/link";
import { PrimaryButton, Spinner } from "@/components/ui";

/**
 * Fallback explainer. A Tabut link code (tabut://link-device/…) only
 * resolves when scanned from INSIDE Tabut (Settings → Devices →
 * Link a device → Add new device). If a plain camera app or browser
 * opens it, it lands here — this page explains that and points back.
 * There is no approve step: scanning records the device locally on
 * the phone, and the web signs in with username + password.
 */
function LinkPageInner() {
  const params = useSearchParams();
  const code = params.get("code") ?? "";

  return (
    <div className="flex min-h-screen items-center justify-center bg-bg px-4 py-6 text-ink">
      <motion.div
        className="w-full max-w-[480px] rounded-[24px] border border-line bg-panel p-[6%] shadow-xl"
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
      >
        <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-card text-brand">
          <QrCode size={28} />
        </div>
        <h1 className="text-headline font-bold">This code only works inside Tabut</h1>
        <p className="mt-2 text-body leading-relaxed text-muted">
          A Tabut link code is scanned from the Tabut app itself — a camera app or a browser
          cannot open it. On your phone:
        </p>
        <ol className="mt-3 list-none space-y-2.5 text-body leading-relaxed">
          {[
            "Open Tabut → Settings → Devices → Link a device.",
            "Tap Add new device.",
            "Point the camera at the QR code on your computer.",
          ].map((step, i) => (
            <li key={i} className="flex gap-3">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand text-sm font-bold text-white">
                {i + 1}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
        {code && (
          <div className="mt-4 rounded-[12px] bg-card p-3 font-mono text-[13px] break-all">
            {code}
          </div>
        )}
        <div className="mt-4 rounded-[12px] bg-warnbg p-3 text-[13.5px] leading-relaxed text-warntext">
          <span className="inline-flex items-start gap-2">
            <Smartphone size={16} className="mt-0.5 shrink-0" />
            <span>
              Scanning records this browser on your phone only. It does not sign the web in or
              sync chats — sign in on your computer with your Tabut username and password.
            </span>
          </span>
        </div>
        <Link href="/" className="mt-5 block">
          <PrimaryButton className="w-full">
            <ArrowLeft size={20} /> Back to Tabut Web
          </PrimaryButton>
        </Link>
      </motion.div>
    </div>
  );
}

export default function LinkPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-bg text-ink">
          <Spinner label="Loading…" />
        </div>
      }
    >
      <LinkPageInner />
    </Suspense>
  );
}
