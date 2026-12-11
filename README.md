<div align="center">

# Tabut Web

**The web client for Tabut — end-to-end encrypted messaging in your browser.**

On a desktop or laptop, scan the QR with the Tabut phone app and this
browser becomes a real second device: same chats, same encryption, no
password typed twice. On phones and tablets there is no QR — you
can't scan your own screen — just the login form and the app download.

![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js)
![TypeScript](https://img.shields.io/badge/TypeScript-5-blue?logo=typescript)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-38bdf8?logo=tailwindcss)
![E2EE](https://img.shields.io/badge/E2EE-X3DH_%2B_Double_Ratchet-green)

</div>

---

## What it does

| Area              | Details                                                                                                                                                                                                                                  |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Sign in**       | On large screens (desktop/laptop), scan the landing-page QR with the phone app — the browser signs itself in and lands in your chats. Username + password works everywhere, including creating a brand-new account with no phone at all. |
| **Chats**         | 1-1 and group chat, replies, reactions, pins, edit/delete, forwarding, disappearing-message timers, screen-protect enforcement (no save/forward while it's on).                                                                          |
| **Media**         | Photos, videos, voice notes, documents, stickers — auto-downloaded and ready to open, drag & drop files straight into a chat.                                                                                                            |
| **Stories**       | View and post stories, with view counts.                                                                                                                                                                                                 |
| **Share**         | Screen/camera share links (blind-auth: the password never reaches the server) and join-with-link.                                                                                                                                        |
| **Devices**       | Linked-devices list with approve/unlink; a web-only account's first browser becomes its primary device automatically.                                                                                                                    |
| **Download card** | The landing page always offers the latest Android release and picks the right APK for the visitor's phone — **New phone / Old phone / All phones**, with a **Recommended** tag on the auto-picked one.                                   |

## Encryption — the honest summary

- 1-1, group, story, sync and share traffic is **end-to-end encrypted**
  (X3DH + Double Ratchet, byte-compatible with the phone app). The
  server relays sealed envelopes it cannot read, and the web client
  **fails closed**: if a peer has devices but their keys can't be
  fetched, the message is not sent — never silently downgraded.
- Browser keys live in `localStorage` (identity key, prekeys, ratchet
  state). A browser has no EncryptedSharedPreferences equivalent, so
  anyone with access to the browser profile can read them. Use a
  trusted computer.
- Not E2EE by design: profile/group photos, message metadata
  (who/when), and the local copies on your own devices.

## Configuration

The server address comes **only** from an environment variable —
it is never hardcoded in the source code.

| Variable                    | Required | Value                                                                                          |
| --------------------------- | -------- | ---------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_TABUT_API_URL` | **Yes**  | Base URL of the Tabut server, no trailing slash — e.g. `https://your-tabut-server.example.com` |

> **About "hiding" the API address:** `NEXT_PUBLIC_*` values are baked
> into the browser bundle at build time, so any visitor can see the
> API address in their network tab. That is true of every web app —
> an API address is not a secret and cannot be hidden from the
> browser that has to call it. What the env variable _does_ give you:
> the address stays out of the source code and repo, and you can
> point the site at a different server without touching code.
> Real secrets (tokens, keys) never belong in `NEXT_PUBLIC_*` —
> they stay on the server, where this client never sees them.
> The actual protection is server-side: auth, per-IP rate limits,
> and E2EE.

## Run locally

```bash
npm install
cp .env.example .env.local   # then set NEXT_PUBLIC_TABUT_API_URL
npm run dev                  # http://localhost:3000
```

Point `NEXT_PUBLIC_TABUT_API_URL` at a running Tabut server
(`http://localhost:3210` for a local server build).

## Deploy on Vercel

1. Push this folder to GitHub and import it in Vercel
   (**Add New → Project**). Framework preset: **Next.js** (auto-detected).
2. **Before the first deploy**, open
   **Project → Settings → Environment Variables** and add:

   | Name                        | Value                                            |
   | --------------------------- | ------------------------------------------------ |
   | `NEXT_PUBLIC_TABUT_API_URL` | your Tabut server's base URL (no trailing slash) |

3. Deploy. The landing footer should read
   `Server online · v<server> · Tabut Web v<web>` — that line is your
   proof the env variable and the server are both right.
4. Changed the variable later? **Redeploy** — `NEXT_PUBLIC_*` values
   are baked in at build time, so a running deployment keeps the old
   value until the next build.

No database or extra service is needed — the web client is static
plus browser-side calls to the Tabut server.

## How it fits together

```
Browser (this app) ──HTTPS / WSS──► Tabut server (Rust/Axum) ◄──► Phone app (Kotlin)
        │                                   │
        └── device keys in localStorage     └── sealed envelopes only — never plaintext
```

- **Multi-device E2EE:** every device (phone, each browser) has its
  own identity + prekeys; senders encrypt once per recipient device,
  plus sync copies to their own other devices.
- **QR sign-in (large screens only):** on desktop/laptop (≥1024px)
  the landing page offers this browser as a device; scanning with
  the phone approves it and the browser lands in `/home` signed in.
  Codes live 10 minutes and refresh silently. On phones and tablets
  the QR is not shown and no link code is ever requested — the
  login form and the download card are the whole landing page.
- **Latest-release card:** asks the server (`GET /app/latest`) and
  GitHub in parallel and shows the newer answer, revalidating behind
  a short cache so a new publish appears without a manual refresh.

## Project layout

```
src/
├── app/
│   ├── page.tsx            # Landing: QR sign-in, login, APK download card
│   ├── home/page.tsx       # Chat shell (3-pane / mobile single-pane)
│   ├── link/page.tsx       # Explainer for camera-app QR scans
│   └── globals.css         # Colour variables + Tailwind theme
├── lib/
│   ├── tabut.ts            # API client — API_URL from env, WS, sessions
│   ├── e2ee.ts             # X3DH + Double Ratchet, device linking, sync
│   ├── device.ts           # Phone detection for the APK auto-pick
│   ├── github.ts           # Latest-release lookup (server + GitHub)
│   └── share.ts            # Screen/camera share (blind-auth links)
└── components/             # Chat UI, sheets, stories, devices, share
tests/
└── e2ee.test.ts            # Crypto interop tests (node --test)
```

Design rules: every colour is a CSS variable in `globals.css`
(no hardcoded hex in components), Outlined icons, top toasts,
bottom sheets that read as modals, plain words for anything a
visitor must understand (technical names only in small captions).

## Versions

| Piece        | Version                                           |
| ------------ | ------------------------------------------------- |
| Tabut Web    | **v1.4.30**                                       |
| Tabut server | 1.5.7 (real-IP rate limits, 10-minute link codes) |
| Phone app    | v3.14.4 (GitHub release v3.8.3)                   |

Deploy order when both change: **server first, then web** — and
check the landing footer after each step; it names both versions.

### Recent changes

- **v1.4.30** — QR sign-in shows on large screens only (desktop/
  laptop); phones and tablets get the login form + download card,
  and never request a link code. Smaller **Recommended** tag.
- **v1.4.29** — server address comes only from
  `NEXT_PUBLIC_TABUT_API_URL`; no raw API URL anywhere in the code.
- **v1.4.28** — QR start failures back off (5s → 60s) instead of
  hammering every 4s; footer stays on "Waking server…" through a
  cold start instead of declaring the server unreachable.
- **v1.4.27** — APK chooser in plain words (**New phone / Old
  phone / All phones** + Recommended tag), auto-picked per phone.
