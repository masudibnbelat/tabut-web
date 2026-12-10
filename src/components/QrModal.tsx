// QR modal — the phone app's QR tile: white rounded tile, @username title,
// Copy link + Share buttons (QrCodes.kt / AccountSheets.kt).
"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Check, Copy, Share2 } from "lucide-react";
import { GhostButton, Modal, PrimaryButton, Spinner } from "@/components/ui";

export function QrModal({
  open,
  onClose,
  title,
  qrContent,
  copyText,
  note,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  qrContent: string;
  copyText: string;
  note?: string;
}) {
  const [dataUrl, setDataUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCopied(false);
    setShared(false);
    let alive = true;
    QRCode.toDataURL(qrContent, {
      width: 480,
      margin: 1,
      color: { dark: "#111111", light: "#ffffff" },
    })
      .then((url) => {
        if (alive) setDataUrl(url);
      })
      .catch(() => {
        if (alive) setDataUrl("");
      });
    return () => {
      alive = false;
    };
  }, [open, qrContent]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(copyText);
    } catch {
      // Clipboard blocked — user can long-press the text instead.
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  async function share() {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title, text: copyText, url: copyText.startsWith("http") ? copyText : undefined });
        setShared(true);
        return;
      } catch {
        // Share cancelled — fall through to copy.
      }
    }
    await copy();
    setShared(true);
  }

  return (
    <Modal open={open} onClose={onClose} title={title}>
      <div className="qr-modal">
        {dataUrl ? (
          <div className="mx-auto w-[220px] rounded-[20px] bg-white p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={dataUrl} alt={`QR code for ${title}`} className="block h-full w-full" />
          </div>
        ) : (
          <Spinner label="Drawing QR code…" />
        )}
        {note && <p className="mt-4 text-caption leading-relaxed text-muted">{note}</p>}
        <div className="mt-4 flex gap-2.5">
          <GhostButton onClick={() => void copy()} className="flex-1">
            {copied ? <Check size={18} /> : <Copy size={18} />} {copied ? "Copied" : "Copy link"}
          </GhostButton>
          <PrimaryButton onClick={() => void share()} className="flex-1">
            <Share2 size={18} /> {shared ? "Shared" : "Share…"}
          </PrimaryButton>
        </div>
      </div>
    </Modal>
  );
}
