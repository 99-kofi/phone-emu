# Phone Dialer · `*170#` Balance Check

An interactive, real-time phone dialer built from the two reference screenshots in this folder:

| Reference | What it defines |
| --- | --- |
| `IMG_3469.png` | The white iOS-style dialer: circular keys with letter groups, green call button, Calls / Contacts / Keypad pill navigation and search. |
| `74E99FDC-63E4-4F82-8F66-3E6897BACE7B.png` | The dark `#505050` USSD response screen showing **Current Balance: GHS 555.14, Available Balance: GHS 555.14** with a white **Dismiss** button. |

Dial `*170#` on the keypad and press the green call button — the dark balance screen appears, matching the second screenshot. The balance is live: if it changes on the server while the screen is open, the text on the phone updates instantly.

Zero dependencies. Node.js 18+ is enough for the local server, and the same code deploys to Vercel as static files plus one Function (no build step, no npm packages).

## Run it

```powershell
npm start
# -> http://127.0.0.1:3000
```

Then open <http://127.0.0.1:3000> in a browser.

- The phone is the only screen and stays centered at any window size. Above 700 px wide it is shown inside a dark bezel; at phone widths (≤ 700 px) the bezel is dropped and the layout matches the 414×896 reference exactly.
- **On an iPhone 11 (414×896):** the UI goes full-bleed and scales to the visible viewport, so it fits at 1:1 in full-screen / standalone and shrinks cleanly to stay above Safari's toolbars. It re-fits live as the toolbars show or hide, rotates to landscape without clipping under the notch, respects the safe-area insets (notch and home indicator), avoids auto-zoom on the search field, and tints Safari's bars to match the active screen (white dialer, `#505050` balance screen, dark call screen). Disable hover-only effects on touch so tapped keys don't stay highlighted.
- To try it on the phone itself over Wi-Fi, bind to all interfaces and open your computer's LAN address on the iPhone:

  ```powershell
  $env:HOST=0.0.0.0; npm start
  # on the iPhone (same Wi-Fi): http://<computer-ip>:3000
  ```

- To change the balance (and watch an open `*170#` screen update live), update it through the API or `data/balance.json`:

  ```powershell
  Invoke-RestMethod -Uri http://127.0.0.1:3000/api/balance -Method Post `
    -ContentType 'application/json' -Body '{"currentBalance":605.14,"availableBalance":605.14}'
  ```

- Change the port or bind address with environment variables:

  ```powershell
  $env:PORT=8080; $env:HOST=0.0.0.0; npm start
  ```

- `npm run dev` restarts the server automatically when `server.js` changes.

## Deploy on Vercel

The repo is ready to deploy as-is: no framework, no build command, no dependencies.

- `index.html`, `styles.css`, `app.js` and `favicon.svg` are served as static files.
- `api/index.js` is a single Node.js Function handling every `/api/*` route, routed via the rewrite in `vercel.json`.
- `lib/` holds shared balance helpers, the Function handler, and the balance store.
- `server.js`, `data/` and the reference PNGs are local-only and excluded from the deployment via `.vercelignore`.
- `vercel.json` pins `"framework": null` (the **Other** preset). This matters: with the Node preset, Vercel treats the root `app.js` as a server entrypoint and fails with `ReferenceError: document is not defined`. The setting in `vercel.json` overrides the project's Framework Preset, so keep it even if the dashboard shows "Node".

**Option A — GitHub integration (recommended):** in Vercel choose **Add New → Project → Import** `99-kofi/phone-emu`. Keep the framework preset as **Other** and leave build/output settings empty. After that, every push to `main` deploys to production automatically.

**Option B — Vercel CLI:**

```powershell
vercel          # links/creates the project; the first deployment becomes production
vercel --prod   # later production deployments
```

### Balance storage on Vercel

Serverless functions do not keep a writable disk, so the Vercel Function picks its balance store at runtime:

- **Default (no setup):** the balance lives in memory on the warm Function instance. Everything works and `*170#` always shows at least the default `GHS 555.14`, but a `POST /api/balance` update can reset on a cold start and may not reach clients served by another instance.
- **Shared and durable (optional):** add an **Upstash Redis** integration from the Vercel Marketplace to the project (the free tier is plenty) and redeploy. Vercel injects `KV_REST_API_URL` + `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`), which the Function detects automatically. It stores the balance under `phonecall:balance:v1` via the Redis REST API (still zero npm packages), and the SSE stream polls it about once per second so every open `*170#` screen updates live.

`GET /api/health` reports which one is active (`"storage": "memory"` or `"redis"`).

```powershell
# update the deployed balance (replace with your deployment URL)
Invoke-RestMethod -Uri https://<your-deployment>/api/balance -Method Post `
  -ContentType 'application/json' -Body '{"currentBalance":605.14,"availableBalance":605.14}'
```

> The API is intentionally unauthenticated so the demo works out of the box.

SSE on Vercel: the Function allows 30 seconds (`vercel.json`), the event stream closes cleanly after ~20 seconds, and the browser's `EventSource` reconnects automatically using the `retry: 2500` hint — so live balance updates continue without any client changes.

### Offline / standalone mode

You can also open `index.html` directly from disk (`file://`). The app notices the API is unavailable and runs offline:

- the balance is kept in `localStorage` (`phonecall.balance.v1`) and survives reloads,
- `*170#` returns the locally stored balance after the same short delay,
- other tabs on the same origin stay in sync via `BroadcastChannel`.

## What you can do

- **Dial `*170#`** with the keypad, the on-screen buttons or your physical keyboard, then press the green call button.
  - A brief "Checking balance…" spinner is shown, then the two-line balance result appears on the dark USSD screen.
  - While the screen is open, balance changes are pushed over Server-Sent Events and the text updates in place with a subtle pulse.
  - **Dismiss** (or `Esc` / `Enter`) closes the screen, clears the dialer and records a `Balance check · GHS 555.14` entry in **Calls**.
- **Dial any other USSD code** (`*123#`, …) — the server replies with `Invalid MMI code. Please check the code and try again.` on the same dark screen.
- **Dial a normal number** — opens a simulated call screen: "calling…" for ~1.8 s, then a running `mm:ss` timer. End with the red button or `Esc`. The call is logged in **Calls** as `Outgoing · 00:07` or `Outgoing · Cancelled`.
  - Demo contacts: Ama Mensah, Kwame Osei, Efua Boateng, Kojo Antwi, Abena Owusu, plus **Mobile Money `*170#`**.
- **Key feedback** — real DTMF tones (Web Audio) and haptic vibration where supported.
- **Long-press `0`** inserts `+` at the start of the number; **long-press backspace** clears the whole number.
- **Tabs** — *Calls* lists recent balance checks and calls (tap an entry to put its number back on the keypad, `Clear` empties the list); *Contacts* fills the keypad on tap; the call icon dials immediately.
- **Search** — the round button next to the tab bar searches contacts and recent calls; `Enter` picks the first result.
- **Balance updates** — `POST /api/balance` changes the balance (saved to `data/balance.json` locally, or to Redis/in-memory on Vercel) and pushes it over SSE, so any open `*170#` screen updates live.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `0`–`9`, `*`, `#` | Type on the keypad (from *Calls* / *Contacts* a digit also jumps back to the keypad) |
| `+` | Insert `+` at the start of an empty number |
| `Backspace` / `Delete` | Delete the last character (`Shift+Backspace` clears all) |
| `Enter` | Call / run USSD · dismiss the USSD screen · pick the first search result |
| `Esc` | Dismiss USSD · end a call · close search · return to the Keypad tab |

Keys are ignored while typing in the search box, and `Enter`/`Space` still activate whichever button has focus.

## Project layout

```
index.html      Markup: phone (dialer, USSD, call views) and inline SVG icons
styles.css      Styling, measured against the reference screenshots, responsive scaling
app.js          Client logic: keypad, USSD flow, SSE live updates, simulated calls, tabs, search
favicon.svg     App icon
api/index.js    Vercel Function: all /api/* routes (Web fetch handler, SSE streaming)
lib/balance.js  Shared balance validation, timestamp and USSD formatting helpers
lib/store.js    Vercel balance store: Upstash Redis REST (optional) or per-instance memory
lib/vercel-api.js  Request routing and handlers used by api/index.js
server.js       Zero-dependency local server: static files, JSON API, SSE, data/balance.json
vercel.json     Vercel rewrites and Function configuration (duration, cancellation)
.vercelignore   Local-only files excluded from Vercel deployments
data/balance.json  Local persisted balance (created automatically; excluded from static serving)
```

The two original PNG screenshots are left untouched.

## API

All responses are JSON. The local server listens on `127.0.0.1:3000` by default; on Vercel the same routes are served by `api/index.js`.

### `GET /api/health`

```json
{ "ok": true, "service": "phone-dialer", "time": "2026-12-18T14:44:44.129Z" }
```

On Vercel the response also includes `"storage": "memory"` or `"storage": "redis"`.

### `GET /api/balance`

```json
{
  "currentBalance": 555.14,
  "availableBalance": 555.14,
  "currency": "GHS",
  "updatedAt": "2026-12-18T14:44:37.263Z"
}
```

### `POST /api/balance`

Updates one or both amounts, persists them (`data/balance.json` on the local server, the Redis store when configured on Vercel), broadcasts a `balance` SSE event (locally; polled and pushed on Vercel) and returns `{ "ok": true, "balance": { … } }`.

```powershell
# add GHS 50 to both balances
Invoke-RestMethod -Uri http://127.0.0.1:3000/api/balance -Method Post `
  -ContentType 'application/json' -Body '{"currentBalance":605.14,"availableBalance":605.14}'
```

Amounts must be finite numbers between `0` and `99,999,999.99` (rounded to 2 decimals); anything else returns `400` with `{ "ok": false, "error": "…" }`.

### `POST /api/ussd`

```powershell
Invoke-RestMethod -Uri http://127.0.0.1:3000/api/ussd -Method Post `
  -ContentType 'application/json' -Body '{"code":"*170#"}'
```

`*170#` response:

```json
{
  "ok": true,
  "code": "*170#",
  "text": "Current Balance: GHS 555.14, Available Balance: GHS 555.14",
  "currentBalance": 555.14,
  "availableBalance": 555.14,
  "currency": "GHS",
  "updatedAt": "2026-12-18T14:44:37.263Z"
}
```

Any other code:

```json
{ "ok": false, "code": "*123#", "text": "Invalid MMI code. Please check the code and try again." }
```

A missing/blank `code` returns `400`.

### `GET /api/events`

A Server-Sent Events stream (`text/event-stream`). On connect it immediately sends the current balance, then a `balance` event on every change, plus a `: ping` comment every 20 s.

```
retry: 2500

event: balance
data: {"currentBalance":605.14,"availableBalance":605.14,"currency":"GHS","updatedAt":"…"}
```

## How the `*170#` flow works

1. The dialer recognises codes that start with `*` and end with `#` and opens the dark USSD screen with a short spinner.
2. It calls `POST /api/ussd` with `{ "code": "*170#" }` and waits at least ~0.7 s so the transition is visible.
3. The server answers from its live balance state; the client renders the result as the two lines from the reference screenshot, built from the current balance values.
4. If the balance changes while the result is on screen (for example via `POST /api/balance` from another client or script), the SSE `balance` event updates the two lines in place.
5. If the server cannot be reached, the app falls back to the last known balance in offline mode.

## Connecting real USSD (optional)

Calls and USSD are **simulated** in this project — no telephony credentials or modem are included. To drive real USSD from a GSM modem, Android phone gateway or an aggregator (e.g. a mobile-money USSD gateway), replace the body of `handleUssd()` in `server.js` (local) and in `lib/vercel-api.js` (Vercel) with a call to your gateway, keeping the same response shape (`ok`, `code`, `text`, `currentBalance`, `availableBalance`, `currency`, `updatedAt`). The front-end needs no changes. If you also want real voice calls, the **green call button** → `startCall()` in `app.js` is the single place to swap in your telephony provider's click-to-call API.
