# Tabut Web — v1.1.2

Tabut-এর ওয়েব ক্লায়েন্ট — WhatsApp Web-এর মতো করে, কিন্তু Tabut-এর নিজের ডিজাইনে
(অ্যাপ v3.13.6, স্ক্রিনশট v3.7.1)। Next.js + TypeScript + Tailwind CSS + Motion + lucide-react।

## v1.1.2-এ যা এলো — ফোনের মতো একটাই লগইন ফর্ম

- **একটাই ফর্ম:** username লিখলেই ৬০০ms পর সার্ভার চেক করে — নাম থাকলে লাল ✗
  "Already registered", না থাকলে সবুজ ✓ "Not registered"। Continue চাপলে সার্ভার
  নিজেই ঠিক করে: থাকলে লগইন, না থাকলে অ্যাকাউন্ট খুলে অটো লগইন — একটাই এন্ডপয়েন্ট
  `POST /auth/user-form`, ফোনের `AuthScreen.kt`-র হুবহু নকল (লাইভে যাচাই করা)।
- **ফোনের নিয়ম:** username ছোট হাতের + স্পেস ছাড়া, ৪–৩২ অক্ষর, সংখ্যা দিয়ে শুরু
  নয়; পাসওয়ার্ড শুধু সংখ্যা, কমপক্ষে ৪ অক্ষর — ফোনের মতোই।
- নতুন অ্যাকাউন্ট হলে recovery words ফোন অ্যাপ থেকে সেট করতে হবে (Settings →
  Account) — ওগুলো ছাড়া অ্যাকাউন্ট ফেরত পাওয়া যাবে না।

## v1.1.1-এ যা এলো — নতুন ল্যান্ডিং পেজ

- **ছোট করে সাজানো:** হেডলাইন এক লাইন, বর্ণনা এক লাইন, নিচে ৩টা ছোট ধাপ।
- **QR কোড ফিরল:** ফোনের ক্যামেরায় স্ক্যান করলেই অ্যাপ ডাউনলোড শুরু হবে।
- **Download বোতাম:** ক্লিকে GitHub থেকে সবশেষ রিলিজ খুঁজে (আজ v3.7.6) সঠিক APK
  ডাউনলোড শুরু করে — arm64 (বেশিরভাগ ফোন), না পেলে universal। অন্য APK-গুলো
  "Other downloads"-এ থাকে। GitHub না পৌঁছালে রিলিজ পেজ খুলে দেয়।
- **লগইন ফর্ম:** আগের মতোই — username + password, তারপর হোমে লিংক কোড।
- Responsive: ফোনে কার্ড দুটো একটার নিচে একটা বসে।

## v1.1.0-এ যা এলো — E2EE, এই ব্রাউজার এখন আসল দ্বিতীয় ডিভাইস

সার্ভার **1.5.0**-তে মাল্টি-ডিভাইস এসেছে (Signal-এর মতো — প্রত্যেক ডিভাইসের
আলাদা চাবি), আর ওয়েব এখন সেটা ব্যবহার করে:

1. **লিংক করলেই দ্বিতীয় ডিভাইস:** লগইনের পর এই ব্রাউজার নিজের X25519 চাবি
   বানিয়ে `POST /devices/register` করে, তারপর QR দেখায় — **QR কোডটাই ডিভাইস
   আইডি** (`tabut://link-device/<device_id>?name=Tabut%20Web`)। ফোনে
   **Tabut → Settings → Devices → Link a device → Add new device** থেকে
   স্ক্যান করলে ফোন `POST /devices/:id/approve` করে; তবেই ব্রাউজার approved
   হয়, নিজের prekey (signed id 1 + ৫০টা one-time) আপলোড করে, আর
   `/ws?token=...&device_id=...` দিয়ে কানেক্ট করে। Approve না হওয়া পর্যন্ত
   এই ব্রাউজার কিছুই পায় না — পাসওয়ার্ড জানলেই কেউ চুপচাপ দ্বিতীয় ডিভাইস
   যোগ করতে পারবে না। লিংক ছাড়া এগোনোর রাস্তা নেই — legacy সকেটে চললে ফোনের
   live মেসেজ ছিনিয়ে নিত, তাই ওটা রাখা হয়নি।
2. **১-১ চ্যাট এখন E2EE (যার ডিভাইস আছে):** মেসেজ পাঠানোর সময় ওয়েব দেখে
   `GET /users/<peer>/devices` — যার যত approved ডিভাইস আছে, প্রত্যেকটার
   জন্য আলাদা করে X3DH + Double Ratchet-এ সিল করে (`e2ee3.`/`e2ee2.` — ফোনের
   `E2eeService.kt`-র সাথে বাইট-হুবহু একই ফরম্যাট) আর `to_device` দিয়ে আলাদা
   ফ্রেমে পাঠায়। চ্যাটের উপরে তালা দেখায়: **End-to-end encrypted**। নিজের
   অন্য ডিভাইসে (যেমন আরেক ব্রাউজার) পাঠানো মেসেজের কপিও যায় (`sync: true`)
   — ওটা নিজের পাঠানো মেসেজ হিসেবে দেখায়, ইনকামিং হিসেবে নয়।
3. **সত্যিটাসহ fallback:** যার কোনো ডিভাইস নেই (পুরনো ফোন অ্যাপ) — তার কাছে
   আগের মতোই plaintext envelope যায়, আর UI-তে লেখা থাকে **NOT E2EE**।
   এনক্রিপ্ট করার মতো bundle না থাকলে ওয়েব কখনোই চুপচাপ plaintext পাঠায়
   না — ডিভাইস আছে কিন্তু চাবি আনা গেল না, এমন হলে মেসেজ পাঠানোই হয় না,
   এরর দেখায়।
4. **Settings → Devices এখন আসল লিস্ট:** `GET /devices` থেকে সার্ভারের
   লিস্ট — নাম, Approved/Waiting, শেষ দেখা। **Unlink** চাপলে
   `DELETE /devices/:id` — ওই ডিভাইস সাথে সাথে আর মেসেজ পায় না। নিজের
   ব্রাউজার unlink করলে সেটা আবার নতুন ডিভাইস হিসেবে লিংক হতে চায়।
5. **চাবি কোথায় থাকে (সত্যি কথা):** ফোন EncryptedSharedPreferences-এ চাবি
   রাখে; ব্রাউজারে ওরকম কিছু নেই। Identity চাবি, prekey আর ratchet state
   এই ব্রাউজারের `localStorage`-এ plaintext থাকে — লগইন টোকেন যেমন থাকে।
   ব্রাউজার প্রোফাইলে যার হাত যায়, সে চাবি পড়তে পারবে। এটা ওয়েব
   ক্লায়েন্টের সীমা — লুকানো হয়নি।

## v1.0.1-এ যা ঠিক হলো (আপনার তিনটা রিপোর্ট)

1. **চোখ (Eye) এলো:** হোমের উপরে, Connected-এর পাশে চোখের বোতাম — ফোনের মতোই।
   ১-২ বার ট্যাপ (৯০০ms-এর মধ্যে) করলে **Screen Share** শিট খোলে; ৩ বার দ্রুত
   ট্যাপ করলে **Black Hole** শিট খোলে। Share শিটে Screen/Camera বেছে **Create
   share link** চাপলে আসল লিংক তৈরি হয় (`POST /share/create`, লিংক
   `https://tabut.onrender.com/share/<roomId>?p=<password>`) — লিংকটা কপি করে
   যে কাউকে দিলে সে দেখতে পাবে, একবার ফোন অ্যাপ থেকে broadcast শুরু হলে।
   **তবে:** এই ব্রাউজার থেকে নিজের স্ক্রিন/ক্যামেরা live broadcast করা v1.0.1-এ
   এখনো যায় না — লিংক আসল, broadcast-টা ফোন অ্যাপ থেকে শুরু করতে হয়। Join
   ট্যাবে লিংক বসিয়ে **Join share** চাপলে সার্ভার যাচাই করে (`POST /share/join`,
   host-এর নাম দেখায়) তারপর সার্ভারের viewer পেজ খোলে। শেয়ার চালু থাকলে চোখে
   লাল ডট জ্বলে, শিট থেকে **End share** চাপলে (`POST /share/revoke`) লিংক মরে
   যায়। Black Hole ফোনের অ্যাপেই থাকে — ওয়েবে খোলে না, শিটে সেটা স্পষ্ট লেখা
   আছে, বদলে **Note to self** খোলার বোতাম আছে।
2. **Buddies এলো — গ্রুপ থেকে:** Buddies আসলে ফোনের লোকাল ডাটাবেজে থাকে,
   সার্ভারে Buddies-এর কোনো endpoint নেই — তাই ওয়েব ফোনের Buddy লিস্ট আনতে
   পারে না (আনতে গেলে বানানো endpoint লাগত, সেটা করা হয়নি)। বদলে **Buddies →
   From your groups** সেকশনে আপনার গ্রুপের সবাইকে দেখায় (গ্রুপের `members[]`
   থেকে, নিজেকে বাদ দিয়ে) — ট্যাপ করলে 1-1 চ্যাট খোলে। যারা আগেই Buddies-এ
   আছে, তারা ওখানেই একবারই দেখায়, এখানে আর দেখায় না।
3. **প্রোফাইল ছবি ঠিক হলো — আংশিক, সত্যিটাসহ:** Avatar এখন প্রথমে বাইট
   ডাউনলোড করে দেখে Content-Type। আসল ছবি (`image/*`) হলে দেখায়। কিন্তু
   আপনার (professor) ছবি সার্ভার থেকে `application/octet-stream` হিসেবে আসে —
   এটা **এনক্রিপ্ট করা (.tpe) ছবি**, ফোনের অ্যাপ `avatar_key_<user>` চাবি দিয়ে
   খোলে, চাবিটা শুধু ফোনেই থাকে। ব্রাউজার কখনোই এটা দেখাতে পারবে না — তাই
   এমন ছবি initials + ছোট তালা (lucide Lock আইকন) ব্যাজ হিসেবে দেখায়,
   যাতে বোঝা যায় ছবি আছে কিন্তু এনক্রিপ্ট করা। ছবি না থাকলে (যেমন sagor,
   pishac) শুধু initials দেখায় — সেটাই ঠিক। উপরে নিজের প্রোফাইল ছবিও
   এখন হেডারে আসে (চোখের পাশে, ট্যাপ করলে Settings খোলে)।
   আর নিচের ন্যাভবারের গ্লিচটাও ঠিক করা হয়েছে: ন্যাভবার দুটো এখন
   `relative z-10` আর সাইডবার `overflow-hidden` — নিজের কোনো এলিমেন্ট আর
   ন্যাভবারের উপরে উঠতে পারবে না; Buddies-এর সংখ্যা-ব্যাজটাও ঠিক জায়গায়
   বসানো হয়েছে (`absolute -top-1.5 -right-2.5`)।

## আজ যা কাজ করে (সার্ভারে কোনো পরিবর্তন ছাড়াই)

- **লগইন:** ইউজারনেম + পাসওয়ার্ড দিয়ে `POST /login` — এটাই ওয়েবের লগইন।
- **গ্রুপ চ্যাট:** `GET /groups/mine` দিয়ে আসল গ্রুপ, `POST /groups/:id/messages` দিয়ে
  আসল মেসেজ পাঠানো ও `/ws` দিয়ে আসা মেসেজ পড়া — পুরোপুরি কাজ করে।
- **১-১ চ্যাট:** `/ws` দিয়ে পাঠানো ও পাওয়া যায়। প্রথম মেসেজ বন্ধুর কাছে **friend request**
  (`kind: "request"`) হিসেবে যায়; সে Accept করলে (`kind: "accept"`) Buddy হয়।
  **E2EE:** যার approved ডিভাইস আছে (যেমন আরেকটা লিংক করা ব্রাউজার), তার
  কাছে মেসেজ end-to-end encrypted যায় — চ্যাটের উপরে তালা দেখায়। যার ডিভাইস
  নেই (পুরনো ফোন অ্যাপ), তার কাছে আগের মতো plaintext যায় আর UI-তে **NOT E2EE**
  লেখা থাকে। ফোন থেকে আসা E2EE মেসেজ এখনো ওয়েবে পড়া যায় না — "Encrypted
  message — open on your phone to read" দেখায় (ফোনের অ্যাপ আপডেট হলে তবেই
  ফোন↔ওয়েব E2EE হবে — নিচে দেখুন)।
- **Buddies:** Request / Active / Buddies ট্যাব — request `kind: "request"` envelope
  হিসেবে `/ws` দিয়ে আসে; Accept করলে `kind: "accept"` envelope যায়। Decline-এর
  কোনো envelope নেই — ফোনের মতো ওয়েবেও Decline শুধু লোকাল।
- **Note to self:** উপরে pinned — শুধু এই ব্রাউজারে থাকে, সার্ভারে যায় না।
- **Stories:** ফিড দেখা, টেক্সট স্টোরি পোস্ট (`POST /stories`, Friends only),
  view count দেখা, নিজের স্টোরি ডিলিট করা। Encrypted স্টোরি ওয়েবে খোলে না।
- **Calls:** Settings → Calls থেকে LiveKit টোকেন চেক করা যায় (`POST /calls/token`,
  সাথে `livekit/token`, `calls/livekit/token`, `rtc/token` ফলব্যাক — অ্যাপ যেভাবে করে)।
  টোকেন পাওয়া মানেই সার্ভার কনফিগার করা আছে — ব্রাউজারে কল করা পরের কোনো
  ভার্সনের কাজ, এখানে ভান করা হয় না।
- **Settings:** প্রোফাইল এডিট (নাম + ইউজারনেম, আসল endpoint), ছবি বদলানো/মোছা,
  Dark mode, Recovery words (Set/Not set + সেট করা), Linked devices (আসল
  সার্ভার লিস্ট + Unlink), Log out, Delete account (recovery words দিয়ে)।
- **QR (Link a device):** লগইনের পর `/home`-এ QR আসে — `tabut://link-device/<device_id>?name=Tabut%20Web`,
  যেখানে device_id ৩২ অক্ষরের `[A-Za-z0-9_-]`। এটা ফোনের স্ক্যানার
  (`LinkedDevicesStore.kt` parse()) যেভাবে চায়, ঠিক সেভাবে — **QR কোডটাই
  ডিভাইস আইডি**। ফোনে **Tabut → Settings → Devices → Link a device →
  Add new device** থেকে স্ক্যান করলে ফোন ডিভাইসটা approve করে, তবেই এই
  ব্রাউজার মেসেজ পায়। লগইনের আগে QR দেখানো হয় না — ডিভাইস রেজিস্টার করতে
  লগইন লাগে। অন্য কিছু স্ক্যান করলে ফোন বলে: *"This is not a device link
  code. Try again."* `/link` পেজটা শুধু একটা ব্যাখ্যা — কেউ সাধারণ ক্যামেরা
  দিয়ে QR খুললে সেখানে বোঝানো হয় যে স্ক্যানটা Tabut অ্যাপের ভেতর থেকে করতে হয়।

## এখনো যা বাকি — ফোনের অ্যাপ (v1.1.0-এর পরের ধাপ)

ফোন↔ওয়েব E2EE পুরো হতে ফোনের অ্যাপকেও ডিভাইস হতে হবে — সার্ভার 1.5.0
আর ওয়েব 1.1.0 তৈরি, অ্যাপের দিকটা বাকি:

- ফোন নিজেকে `POST /devices/register` দিয়ে ডিভাইস হিসেবে রেজিস্টার করবে
  (নিজের নতুন ডিভাইস identity + prekey), আর QR স্ক্যানে
  `POST /devices/:id/approve` কল করবে।
- `E2eeService` একই ratchet মেশিন `(peer, device_id)` ধরে চালাবে — প্রত্যেক
  ডিভাইসের bundle (`GET /devices/:id/prekeys`) এনে আলাদা করে সিল করবে, আর
  নিজের অন্য ডিভাইসে sync কপি (`to_device` + `sync: true`) পাঠাবে।
- ততদিন: ফোন থেকে ওয়েবে আসা E2EE মেসেজ placeholder-ই থাকবে, আর ওয়েব থেকে
  ফোনে যাওয়া মেসেজ plaintext (NOT E2EE)। সার্ভার-ভিত্তিক QR সাইন-ইন (ফোন
  স্ক্যান করলেই ওয়েব লগইন) এখনো নেই — ফোনের নিজের বলা আচরণ ("linking does
  not sign another device in") বদলাতে হয় বলে এটা করা হয়নি।

## চালানো

```bash
npm install
npm run dev      # http://localhost:3000
npm run build    # প্রোডাকশন বিল্ড
npm start
```

`.env.local` (ঐচ্ছিক):

```
NEXT_PUBLIC_TABUT_API_URL=https://tabut.onrender.com
```

## Vercel-এ ডিপ্লয়

1. এই ফোল্ডার GitHub-এ পুশ করুন।
2. Vercel → Add New Project → রিপো ইমপোর্ট করুন।
3. Environment Variable: `NEXT_PUBLIC_TABUT_API_URL=https://tabut.onrender.com`
4. Deploy। কোনো অতিরিক্ত সার্ভার/ডাটাবেস লাগে না — ফ্রি।

## স্ট্যাক ও ডিজাইন নিয়ম

- **Tailwind CSS v4** (`@import "tailwindcss"`, `postcss.config.mjs`-এ
  `@tailwindcss/postcss`)। **Motion** (`motion` প্যাকেজ, `motion/react`) —
  পেজ/পেন ট্রানজিশন, মডাল, বাবল এন্ট্রান্স, ১৫০–২৫০ms, `prefers-reduced-motion`
  মানে। **lucide-react** — সব আইকন; কোনো ইমোজি আইকন নেই।
- **% সাইজিং:** width/height/padding/margin যতদূর সম্ভব % (যেমন `w-[30%]`,
  `px-[5%]`, `w-full`); fixed px শুধু যেখানে % চলে না — avatar 64px, icon
  20–24px, 1px border, `max-w-[1400px]`-এর মতো cap। টাইটেল `clamp()` দিয়ে fluid।
- **কালার:** সব রং `src/app/globals.css`-এ CSS ভ্যারিয়েবল হিসেবে একবার
  (`:root` + `[data-theme="dark"]`, যেমন `--tabut-blue: #0079FF`) আর Tailwind
  theme (`@theme inline`) সেই ভ্যারিয়েবলগুলোকে পয়েন্ট করে। কম্পোনেন্টে কোনো
  hex রং হার্ডকোড করা নেই — Dark/Light শুধু ভ্যারিয়েবল বদলায়। প্যালেট অ্যাপের
  `Tokens.kt` থেকে নেওয়া।
- **রেসপন্সিভ:** ফোনে একবারে একটা পেন (চ্যাট লিস্ট → ট্যাপ → ব্যাক বাটনসহ চ্যাট,
  নিচে Chats / Buddies / Story / Settings বটম ন্যাভ — ফোনের অ্যাপের মতো);
  ট্যাবলেট/কম্পিউটারে WhatsApp Web-এর মতো ৩-পেন। `md:`/`lg:` ব্রেকপয়েন্ট।
- **শেয়ার্ড কম্পোনেন্ট** (`src/components/ui.tsx`): Modal/BottomSheet, Card,
  Avatar, ChatRow, MessageBubble, FilterChip, IconButton, PrimaryButton,
  GhostButton, EmptyState, Toggle, SearchInput, SectionTitle, Spinner, Ticks।
  সব শিট/কার্ড/মডাল এগুলো দিয়েই বানানো — কোথাও ডুপ্লিকেট মডাল মার্কআপ নেই।

## নিরাপত্তা — সত্যি কথাগুলো

- ওয়েবের ১-১ মেসেজ **E2EE — শুধু যার ডিভাইস আছে তার কাছে** (উপরে দেখুন)।
  যার ডিভাইস নেই, তার কাছে plaintext যায় আর UI-তে NOT E2EE লেখা থাকে।
- E2EE চাবি (identity + prekey + ratchet state) এই ব্রাউজারের
  `localStorage`-এ plaintext থাকে — ফোনের EncryptedSharedPreferences-এর
  মতো সুরক্ষা ব্রাউজারে নেই। ব্রাউজার প্রোফাইলে যার হাত যায়, সে চাবি পড়তে
  পারবে। শুধু নিজের/বিশ্বস্ত কম্পিউটারে ব্যবহার করুন।
- লগইন টোকেন `localStorage`-এ থাকে; Log out করলে মুছে যায়।
- ওয়েবে রেজিস্ট্রেশন নেই — অ্যাকাউন্ট বানাতে হয় ফোনের Tabut অ্যাপে
  (`POST /register`-এর জন্য আসল X25519 চাবি লাগে, যা ওয়েবের নেই)।
- ১-১ হিস্ট্রি সার্ভারে নেই — ফোনের লোকাল SQLite-এ থাকে। ওয়েবে শুধু এখানে শুরু
  করা চ্যাট আর লাইভে আসা মেসেজ থাকে (এই ব্রাউজারের `localStorage`-এ)।
- পুরনো মেসেজ ব্যাকফিল হয় না — ডিভাইস লিংক হওয়ার পর থেকে যা আসে, শুধু সেটাই।

## ফাইল ম্যাপ

```
tabut-web/
├── package.json                  # next, react, qrcode, motion, lucide-react, tailwindcss
├── postcss.config.mjs            # Tailwind v4 PostCSS plugin
├── tsconfig.json / next.config.ts
├── .env.example
├── README.md
└── src/
    ├── app/
    │   ├── layout.tsx            # dark default + MotionConfig (reducedMotion="user")
    │   ├── globals.css           # Tailwind v4 + সব কালার ভ্যারিয়েবল + @theme inline
    │   ├── page.tsx              # ল্যান্ডিং: link-code QR + পাসওয়ার্ড লগইন + সার্ভার স্ট্যাটাস
    │   ├── link/page.tsx         # ফলব্যাক ব্যাখ্যা (QR শুধু Tabut অ্যাপের ভেতর থেকে স্ক্যান হয়)
    │   └── home/page.tsx         # ৩-পেন শেল + WebSocket + চ্যাট/বাডি/স্টোরি/সেটিংস
    ├── lib/tabut.ts              # টাইপ করা API ক্লায়েন্ট, envelope এনকোড/ডিকোড, সেশন,
    │                             # লোকাল স্টোর (চ্যাট/বাডি/রিকোয়েস্ট/নোট), link-code হেল্পার,
    │                             # v1.1.0: /devices/* API + wsUrl(token, deviceId)
    ├── lib/e2ee.ts               # v1.1.0: X25519 + X3DH + Double Ratchet — ফোনের
    │                             # E2eeService.kt-র সাথে বাইট-হুবহু (noble-curves +
    │                             # WebCrypto); ডিভাইস identity/prekey, লিংক ফ্লো, sync
    │                             # পেলোড। টেস্ট: tests/e2ee.test.ts (node --test)
    └── components/
        ├── ui.tsx                # শেয়ার্ড কম্পোনেন্ট লাইব্রেরি (উপরে দেখুন)
        ├── QrModal.tsx           # সাদা QR টাইল + Copy link + Share
        ├── Sheets.tsx            # New chat / New group / Edit profile / Remove Buddy /
        │                         # + মেনু
        ├── DevicesSheet.tsx      # v1.1.0: সার্ভারের ডিভাইস লিস্ট + Unlink
        ├── ShareSheet.tsx        # v1.0.1: Screen Share শিট (Share/Join) + Black Hole শিট
        ├── InfoPanel.tsx         # কন্ট্যাক্ট/গ্রুপ প্রোফাইল প্যানেল
        ├── SettingsView.tsx      # Settings (প্রোফাইল, Appearance, Chat, Calls, Devices,
        │                         # About, Account)
        └── StoriesTab.tsx        # Stories প্যানেল + ভিউয়ার
```
tests/
├── e2ee.test.ts                  # ১৫টা ইউনিট টেস্ট (node --test): Node crypto oracle +
│                                 # Kotlin-মিরর interop + ratchet + QR ফরম্যাট
└── smoke-local.ts                # লোকাল 1.5.0 সার্ভারের বিরুদ্ধে live smoke টেস্ট
                                  # (NEXT_PUBLIC_TABUT_API_URL=... node tests/smoke-local.ts)
```

## ভার্সন

- সার্ভার: Tabut server **1.5.0** (মাল্টি-ডিভাইস; https://tabut.onrender.com, live যাচাই করা)।
- ফোন অ্যাপ: রিপো **v3.13.6** (versionCode 344); স্ক্রিনশটে **v3.7.1**।
- Tabut Web: **v1.1.2** (v1.1.1 থেকে: ফোনের মতো একটাই লগইন ফর্ম —
  `POST /auth/user-form`, লাইভ username চেক, সংখ্যার পাসওয়ার্ড)।

---

# Tabut Web — v1.1.2 (English)

A WhatsApp-Web-style web client for Tabut, in Tabut's own design language
(app v3.13.6, screenshots v3.7.1). Next.js + TypeScript + Tailwind CSS + Motion
+ lucide-react.

## What changed in v1.1.2 — one login form, like the phone

- **One form:** typing a username checks the server 600ms later — red ✗
  "Already registered" if taken, green ✓ "Not registered" if free. Continue
  lets the server decide: login if the name exists, create the account and log
  straight in if not — a single `POST /auth/user-form` endpoint, mirroring the
  phone's `AuthScreen.kt` exactly (verified live).
- **Phone rules:** username lowercase, no spaces, 4–32 chars, never starts with
  a digit; password digits only, at least 4 characters — same as the phone.
- New accounts should set recovery words in the phone app (Settings →
  Account) — without them the account cannot be recovered.

## What changed in v1.1.1 — new landing page

- Shorter copy: one-line headline, one-line description, 3 short steps.
- QR code is back: scan it with the phone camera to download the app.
- Download button: on click it finds the latest release on GitHub (v3.7.6 today)
  and starts the right APK download — arm64 (most phones), universal as fallback.
  Other APKs live under "Other downloads". If GitHub is unreachable it opens
  the releases page.
- Login form unchanged — username + password, then the link code on home.
- Responsive: the two cards stack on phones.

## What changed in v1.1.0 — E2EE, this browser is a real second device

Server **1.5.0** added multi-device (Signal-style — a separate key per
device), and the web now uses it:

1. **Linking makes a second device:** after login the browser generates its
   own X25519 keypair, registers with `POST /devices/register`, and shows the
   QR — **the QR code IS the device id**
   (`tabut://link-device/<device_id>?name=Tabut%20Web`). Scanning from
   **Tabut → Settings → Devices → Link a device → Add new device** makes the
   phone call `POST /devices/:id/approve`; only then does the browser upload
   its prekeys (signed id 1 + 50 one-time) and connect
   `/ws?token=...&device_id=...`. Until approval the browser receives
   nothing — a password alone can never silently add a second device. There
   is no "continue without linking": a legacy socket would steal the phone's
   live delivery, so that path was not kept.
2. **1-1 chats are E2EE now (where the peer has a device):** before sending,
   the web reads `GET /users/<peer>/devices` and encrypts once per approved
   device (X3DH + Double Ratchet, `e2ee3.`/`e2ee2.` — byte-identical to the
   phone's `E2eeService.kt`), sending one frame per device with `to_device`.
   The chat header shows a lock: **End-to-end encrypted**. Sync copies go to
   your own other devices (`sync: true`) and render as your sent messages,
   never as incoming ones.
3. **Honest fallback:** a peer with no devices (old phone app) gets the same
   plaintext envelope as before, labelled **NOT E2EE** in the UI. When a peer
   HAS devices but their bundle cannot be fetched, nothing is sent at all —
   the web never silently downgrades E2EE to plaintext; it shows an error.
4. **Settings → Devices is the real list now:** from `GET /devices` — name,
   Approved/Waiting, last seen. **Unlink** calls `DELETE /devices/:id` and the
   device stops receiving at once. Unlinking this browser makes it set itself
   up as a fresh device again.
5. **Where the keys live (honest):** the phone keeps keys in
   EncryptedSharedPreferences; a browser has no equivalent. Identity key,
   prekey seeds and ratchet state live in this browser's `localStorage` in
   plaintext — same storage the login token already uses. Anyone with access
   to the browser profile can read them. That is the limit of a web client,
   and it is not hidden.

## What changed in v1.0.1

1. **Eye button:** next to Connected in the home header, like the phone. 1–2
   taps (within 900ms) open the Screen Share sheet; 3 quick taps open the
   Black Hole sheet. Share creates a real link (`POST /share/create`,
   `https://tabut.onrender.com/share/<roomId>?p=<password>`); Join validates
   (`POST /share/join`, shows the host name) and opens the server viewer page.
   A red dot on the eye shows while a share is live; End share revokes it
   (`POST /share/revoke`). **Limit:** the browser cannot broadcast its own
   screen/camera in v1.0.1 — the broadcast must start from the phone app.
   Black Hole lives only on the phone; the sheet says so and offers Note to
   self instead.
2. **Buddies from groups:** buddies live in the phone's local DB and the server
   has no buddies endpoint, so the web cannot fetch the phone's buddy list.
   Instead, **Buddies → From your groups** lists people from your groups'
   `members[]` (excluding yourself); tapping one starts a 1-1 chat. People
   already in Buddies are shown once, there.
3. **Avatars:** the Avatar now fetches the bytes first and renders an image
   only for a real `image/*` response. The user's own avatar (professor)
   comes back as `application/octet-stream` — an **encrypted (.tpe) photo**
   the phone decrypts with a key that lives only on the phone — so the web
   shows initials + a small Lock badge. No avatar (e.g. sagor, pishac) shows
   initials, which is correct. Your own avatar now also shows in the home
   header next to the eye (tap → Settings). The bottom-nav overlap is fixed
   too: both navs are `relative z-10`, the sidebar is `overflow-hidden`, and
   the Buddies count badge uses proper `absolute -top-1.5 -right-2.5`
   positioning.

## What works today (no server change)

- **Login:** username + password via `POST /login` — that is the web login.
- **Group chat:** real groups from `GET /groups/mine`, real sending via
  `POST /groups/:id/messages`, live incoming messages over `/ws`.
- **1-1 chat:** send/receive over `/ws`. The first message to someone new is a
  friend request (`kind: "request"`); they become a Buddy when they accept
  (`kind: "accept"`). **E2EE:** messages to a peer with approved devices are
  end-to-end encrypted — the chat header shows a lock. Messages to a peer with
  no devices (old phone app) go as plaintext, labelled **NOT E2EE**. E2EE
  messages arriving from phones still cannot be read on the web (full
  phone↔web E2EE needs the app update — see below).
- **Buddies:** Request / Active / Buddies tabs. Requests arrive as `"request"`
  envelopes over `/ws`; Accept sends an `"accept"` envelope. There is no
  `"decline"` envelope — declining is local-only, like on the phone.
- **Note to self:** pinned at the top; browser-local only, never sent.
- **Stories:** feed, text story posting (`POST /stories`, Friends only), public
  view counts, deleting your own story. Encrypted stories do not open on web.
- **Calls:** Settings → Calls can fetch a LiveKit token (`POST /calls/token`,
  with the app's fallbacks `livekit/token`, `calls/livekit/token`, `rtc/token`).
  A token only proves the server is configured — in-browser calling is a later
  version and is not faked.
- **Settings:** edit profile (display name + username, real endpoints), change /
  remove photo, dark mode, recovery words (Set/Not set + set), linked devices
  (real server list + unlink), log out, delete account (recovery words).
- **QR (Link a device):** after login, `/home` shows the QR —
  `tabut://link-device/<device_id>?name=Tabut%20Web` with a 32-char
  `[A-Za-z0-9_-]` device id — the format the phone scanner
  (`LinkedDevicesStore.kt` parse()) accepts. **The QR code IS the device
  id.** Scan it from **Tabut → Settings → Devices → Link a device → Add new
  device** and the phone approves the device; only then does this browser
  receive messages. No QR is shown before login — registering a device needs
  a login. Anything else makes the phone say *"This is not a device link code.
  Try again."* The `/link` page is only an explainer for when a plain camera
  app opens the code.

## What still needs the phone app (the step after v1.1.0)

For full phone↔web E2EE the phone app must also become a device — the server
1.5.0 and the web 1.1.0 are ready, the app side is not:

- The phone registers itself with `POST /devices/register` (its own device
  identity + prekeys) and calls `POST /devices/:id/approve` when it scans a QR.
- `E2eeService` runs the same ratchet machinery keyed per `(peer, device_id)` —
  fetching each device's bundle (`GET /devices/:id/prekeys`), encrypting once
  per device, and sending sync copies to its own other devices (`to_device` +
  `sync: true`).
- Until then: E2EE messages from the phone stay placeholders on the web, and
  messages from the web to the phone stay plaintext (NOT E2EE). Server-mediated
  QR sign-in (scan → web logs in) still does not exist — it would change the
  behaviour the phone itself states ("linking does not sign another device
  in").

## Run

```bash
npm install
npm run dev      # http://localhost:3000
npm run build
npm start
```

Optional `.env.local`:

```
NEXT_PUBLIC_TABUT_API_URL=https://tabut.onrender.com
```

## Deploy on Vercel

Import the folder's repo, set `NEXT_PUBLIC_TABUT_API_URL=https://tabut.onrender.com`,
deploy. No extra server or database — free.

## Stack & design rules

- **Tailwind CSS v4**, **Motion** (`motion/react`, 150–250ms, respects
  `prefers-reduced-motion`), **lucide-react** for every icon (no emoji icons).
- **% sizing:** widths/heights/paddings/margins in % wherever possible
  (`w-[30%]`, `px-[5%]`, `w-full`); fixed px only where % makes no sense
  (avatars, icons, 1px borders, `max-w-[…]` caps). Fluid type via `clamp()`.
- **Colours:** every colour is a CSS variable once in `src/app/globals.css`
  (`:root` + `[data-theme="dark"]`, e.g. `--tabut-blue: #0079FF`), referenced
  through the Tailwind theme (`@theme inline`). No hex colour is hardcoded in
  any component. Palette from the app's `Tokens.kt`.
- **Responsive:** one pane at a time on phones (list → tap → chat with back
  button, bottom nav Chats / Buddies / Story / Settings like the phone app);
  WhatsApp-Web 3-pane on tablet/desktop (`md:`/`lg:` breakpoints).
- **Shared components** (`src/components/ui.tsx`): Modal/BottomSheet, Card,
  Avatar, ChatRow, MessageBubble, FilterChip, IconButton, PrimaryButton,
  GhostButton, EmptyState, Toggle, SearchInput, SectionTitle, Spinner, Ticks.
  No duplicated modal/card markup anywhere.

## Security — the honest bits

- Web 1-1 messages are **E2EE — only to peers who have a device** (see above).
  Messages to a peer with no devices go as plaintext, labelled NOT E2EE.
- E2EE keys (identity + prekey seeds + ratchet state) live in this browser's
  `localStorage` in plaintext — the phone's EncryptedSharedPreferences has no
  browser equivalent. Anyone with access to the browser profile can read them.
  Use only a trusted computer.
- The login token lives in `localStorage`; Log out clears it.
- No web registration — accounts are created in the phone app (`POST /register`
  needs a real X25519 key the web does not hold).
- 1-1 history is not on the server — it lives in the phone's local SQLite. The
  web lists chats started here plus messages that arrive live (this browser's
  `localStorage`).
- No backfill of old messages — a device only receives what arrives after it
  is linked.

## File map

See the Bangla section above — same tree.

## Versions

- Server: Tabut server **1.5.0** (multi-device; https://tabut.onrender.com, verified live).
- Phone app: repo **v3.13.6** (versionCode 344); screenshots **v3.7.1**.
- Tabut Web: **v1.1.2** (from v1.1.1: one phone-like login form —
  `POST /auth/user-form`, live username check, digits-only password).
