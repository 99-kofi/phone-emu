# Phone Dialer · `*170#` Balance Check

An interactive, real-time phone dialer built from the two reference screenshots in this folder:

| Reference | What it defines |
| --- | --- |
| `IMG_3469.png` | The white iOS-style dialer: circular keys with letter groups, green call button, Calls / Contacts / Keypad pill navigation and search. |
| `74E99FDC-63E4-4F82-8F66-3E6897BACE7B.png` | The dark `#505050` USSD response screen showing **Current Balance: GHS 555.14, Available Balance: GHS 555.14** with a white **Dismiss** button. |

Dial `*170#` on the keypad and press the green call button — the dark balance screen appears, matching the second screenshot. The balance is live: if it changes on the server while the screen is open, the text on the phone updates instantly.

Zero dependencies. Just Node.js 18+ and a browser.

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
- **Balance updates** — `POST /api/balance` changes the balance, saves it to `data/balance.json` and broadcasts it over SSE, so any open `*170#` screen updates instantly.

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
server.js       Zero-dependency Node HTTP server: static files, JSON API, SSE stream
favicon.svg     App icon
data/balance.json  Persisted balance (created automatically; excluded from static serving)
```

The two original PNG screenshots are left untouched.

## API

All responses are JSON. The server listens on `127.0.0.1:3000` by default.

### `GET /api/health`

```json
{ "ok": true, "service": "phone-dialer", "time": "2026-12-18T14:44:44.129Z" }
```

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

Updates one or both amounts, persists them to `data/balance.json`, broadcasts a `balance` SSE event and returns `{ "ok": true, "balance": { … } }`.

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

Calls and USSD are **simulated** in this project — no telephony credentials or modem are included. To drive real USSD from a GSM modem, Android phone gateway or an aggregator (e.g. a mobile-money USSD gateway), replace the body of `handleUssd()` in `server.js` with a call to your gateway, keeping the same response shape (`ok`, `code`, `text`, `currentBalance`, `availableBalance`, `currency`, `updatedAt`). The front-end needs no changes. If you also want real voice calls, the **green call button** → `startCall()` in `app.js` is the single place to swap in your telephony provider's click-to-call API.
