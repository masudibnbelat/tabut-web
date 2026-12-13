// Recovery words gate (v1.4.47) — the web never asked for
// recovery words, so a web-created account could end up with
// no way back in if the password was forgotten. Now:
//  - the landing login/signup checks the status before
//    entering /home and shows this form as a mandatory step
//    (password already typed, so no password field), and
//  - /home checks once per browser session, which covers QR
//    sign-ins and sessions saved before this version; there
//    the password was never typed, so the form asks for it.
// A failed status check never traps anyone: the landing lets
// the user through and /home retries, and if that fails too
// the next login asks again.
"use client";

import { useEffect, useRef, useState } from "react";
import { KeyRound } from "lucide-react";
import {
  ApiError,
  normalizeRecoveryWords,
  recoveryWordsError,
  recoveryWordsStatus,
  setRecoveryWords,
  type Session,
} from "@/lib/tabut";
import { Modal, PrimaryButton } from "@/components/ui";

const inputClass =
  "w-full rounded-[14px] border border-line bg-surface px-4 py-3 text-body outline-none focus:border-brand";

export function RecoveryWordsForm({
  token,
  knownPassword,
  onDone,
}: {
  token: string;
  /** Password just typed on the landing form; omit on /home
   *  (QR / saved session) and the form asks for it. */
  knownPassword?: string;
  onDone: () => void;
}) {
  const [words, setWords] = useState("");
  const [confirm, setConfirm] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const validation = recoveryWordsError(words);
    if (validation !== null) {
      setError(validation);
      return;
    }
    if (normalizeRecoveryWords(confirm) !== normalizeRecoveryWords(words)) {
      setError("The two entries do not match. Type the same words again.");
      return;
    }
    const pwd = knownPassword ?? password;
    if (!pwd) {
      setError("Enter your Tabut password to save the words.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await setRecoveryWords(token, normalizeRecoveryWords(words), pwd);
      onDone();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not save the words. Check your connection and try again.",
      );
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-[20px] bg-brand text-white shadow-lg">
        <KeyRound size={28} />
      </span>
      <h3 className="mt-4 text-center text-headline font-bold">Set recovery words</h3>
      <p className="mt-2 text-center text-caption leading-relaxed text-muted">
        Choose 1–3 words only you know, like{" "}
        <span className="font-semibold text-ink">apple river moon</span>. They are the
        only way back in if you forget your password, and they also reset your Black
        Hole PIN. Tabut can never show them to you again — write them down somewhere
        safe.
      </p>
      <input
        className={`${inputClass} mt-4`}
        placeholder="Recovery words (1–3 words)"
        autoComplete="off"
        autoCapitalize="none"
        autoFocus
        value={words}
        onChange={(e) => setWords(e.target.value)}
      />
      <input
        className={`${inputClass} mt-2.5`}
        placeholder="Type the same words again"
        autoComplete="off"
        autoCapitalize="none"
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
      />
      {knownPassword === undefined && (
        <input
          className={`${inputClass} mt-2.5`}
          type="password"
          placeholder="Your Tabut password"
          autoComplete="current-password"
          inputMode="numeric"
          value={password}
          onChange={(e) => setPassword(e.target.value.replace(/\D/g, ""))}
        />
      )}
      {error && (
        <div className="mt-3 rounded-[14px] bg-dangerbg p-3 text-caption leading-relaxed text-danger">
          {error}
        </div>
      )}
      <PrimaryButton type="submit" disabled={busy} className="mt-4 w-full">
        {busy ? "Saving…" : "Save and continue"}
      </PrimaryButton>
    </form>
  );
}

/** /home guard: once per browser session, ask accounts with
 *  no recovery words to set them. Mandatory (no close), but
 *  a failed status check stays silent and retries next login. */
export function RecoveryWordsHomeGate({ session }: { session: Session }) {
  const [needed, setNeeded] = useState(false);
  const checkedFor = useRef<string | null>(null);

  useEffect(() => {
    const key = `tabut.recoveryWordsChecked.${session.username}`;
    if (checkedFor.current === key) return;
    checkedFor.current = key;
    try {
      if (sessionStorage.getItem(key) === "1") return;
    } catch {
      // storage blocked: still check, just without the memo
    }
    let alive = true;
    recoveryWordsStatus(session.token)
      .then((isSet) => {
        if (!alive) return;
        if (isSet) {
          try {
            sessionStorage.setItem(key, "1");
          } catch {
            // best-effort memo only
          }
        } else {
          setNeeded(true);
        }
      })
      .catch(() => {
        // Network failure must not trap the user behind a
        // modal; the landing check asks again next login.
      });
    return () => {
      alive = false;
    };
  }, [session.token, session.username]);

  if (!needed) return null;
  return (
    <Modal open dismissible={false} onClose={() => undefined}>
      <RecoveryWordsForm
        token={session.token}
        onDone={() => {
          try {
            sessionStorage.setItem(
              `tabut.recoveryWordsChecked.${session.username}`,
              "1",
            );
          } catch {
            // best-effort memo only
          }
          setNeeded(false);
        }}
      />
    </Modal>
  );
}
