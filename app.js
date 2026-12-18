/* ==========================================================================
   Phone Dialer — app logic
   - Interactive keypad with DTMF tones, keyboard support and long-press +
   - *170# runs a USSD balance check; the response screen live-updates over SSE
   - Other numbers open a simulated call screen with a live timer
   - Works with the local server (real-time sync) or standalone via file://
   ========================================================================== */
(() => {
  'use strict';

  /* ---------------------------------------------------------------------- */
  /* Constants                                                               */
  /* ---------------------------------------------------------------------- */

  const USSD_CODE = '*170#';
  const MAX_DIAL_LENGTH = 24;
  const USSD_MIN_DELAY = 700; // ms — short "network" round trip for realism
  const CALL_CONNECT_DELAY = 1800; // ms before a simulated call connects
  const LONG_PRESS_MS = 500;
  const COMPACT_MAX_WIDTH = 700;
  const MAX_RECENTS = 30;

  const LS = {
    balance: 'phonecall.balance.v1',
    recents: 'phonecall.recents.v1',
    tones: 'phonecall.tones.v1',
  };

  const DEFAULT_BALANCE = {
    currentBalance: 555.14,
    availableBalance: 555.14,
    currency: 'GHS',
    updatedAt: new Date().toISOString(),
  };

  const CONTACTS = [
    { name: 'Mobile Money', number: '*170#', note: 'Balance check', bg: '#e3f6e8', fg: '#1c8a42' },
    { name: 'Ama Mensah', number: '024 555 0142', note: '', bg: '#fde8e4', fg: '#c2452f' },
    { name: 'Kwame Osei', number: '020 555 0170', note: '', bg: '#e6effd', fg: '#2d63c8' },
    { name: 'Efua Boateng', number: '055 555 0119', note: '', bg: '#f1e8fb', fg: '#7a45c2' },
    { name: 'Kojo Antwi', number: '027 555 0186', note: '', bg: '#fdf0d9', fg: '#a76a12' },
    { name: 'Abena Owusu', number: '054 555 0133', note: '', bg: '#e0f4f5', fg: '#1b7f86' },
  ];

  const DTMF = {
    '1': [697, 1209], '2': [697, 1336], '3': [697, 1477],
    '4': [770, 1209], '5': [770, 1336], '6': [770, 1477],
    '7': [852, 1209], '8': [852, 1336], '9': [852, 1477],
    '*': [941, 1209], '0': [941, 1336], '#': [941, 1477],
  };

  const SCREEN_BG = { dialer: '#fdfdfd', ussd: '#505050', call: '#14171b' };

  const PHONE_GLYPH =
    '<svg viewBox="0 0 24 24" width="36" height="36" fill="currentColor" aria-hidden="true"><path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2Z"/></svg>';
  const ICON_CALL_SM =
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2Z"/></svg>';
  const ICON_CODE =
    '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.5 7 4 12l4.5 5M15.5 7 20 12l-4.5 5M13.6 5.2l-3.2 13.6"/></svg>';
  const ICON_CALL_BTN =
    '<svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true"><path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2Z"/></svg>';

  /* ---------------------------------------------------------------------- */
  /* DOM references                                                          */
  /* ---------------------------------------------------------------------- */

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const el = {
    app: $('.app'),
    themeColor: $('meta[name="theme-color"]'),
    phone: $('#phone'),
    viewDialer: $('#viewDialer'),
    viewUssd: $('#viewUssd'),
    viewCall: $('#viewCall'),
    panels: $$('.panel'),
    tabButtons: $$('.tab-btn'),
    dialDisplay: $('#dialDisplay'),
    dialNumber: $('#dialNumber'),
    backspaceBtn: $('#backspaceBtn'),
    keypad: $('#keypad'),
    callBtn: $('#callBtn'),
    statusTime: $('#statusTime'),
    ussdChecking: $('#ussdChecking'),
    ussdText: $('#ussdText'),
    dismissBtn: $('#dismissBtn'),
    callAvatar: $('#callAvatar'),
    callName: $('#callName'),
    callNumber: $('#callNumber'),
    callStatus: $('#callStatus'),
    endCallBtn: $('#endCallBtn'),
    recentsList: $('#recentsList'),
    recentsEmpty: $('#recentsEmpty'),
    clearCallsBtn: $('#clearCallsBtn'),
    contactsList: $('#contactsList'),
    searchBtn: $('#searchBtn'),
    searchOverlay: $('#searchOverlay'),
    searchInput: $('#searchInput'),
    searchCancel: $('#searchCancel'),
    searchResults: $('#searchResults'),
  };

  const keyZero = el.keypad.querySelector('[data-key="0"]');

  /* ---------------------------------------------------------------------- */
  /* Small utilities                                                         */
  /* ---------------------------------------------------------------------- */

  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  const pad2 = (n) => String(n).padStart(2, '0');

  function formatAmount(amount) {
    return Number(amount || 0).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  function money(amount, currency) {
    return `${currency || state.balance.currency} ${formatAmount(amount)}`;
  }

  function ussdLines(balance) {
    return [
      `Current Balance: ${money(balance.currentBalance, balance.currency)}, Available Balance:`,
      money(balance.availableBalance, balance.currency),
    ];
  }

  function hhmm(date) {
    const d = date instanceof Date ? date : new Date(date);
    if (Number.isNaN(d.getTime())) return '--:--';
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function formatDuration(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
  }

  function digitsOf(value) {
    return String(value).replace(/\D/g, '');
  }

  function initialsOf(name) {
    const parts = String(name).replace(/[*#+]/g, ' ').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function haptic(ms = 8) {
    try {
      if (typeof navigator.vibrate === 'function') navigator.vibrate(ms);
    } catch {
      /* haptics not supported */
    }
  }

  function blurIfPointer(event) {
    if (event.detail > 0 && event.currentTarget && typeof event.currentTarget.blur === 'function') {
      event.currentTarget.blur();
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Balance model & persistence                                             */
  /* ---------------------------------------------------------------------- */

  function normalizeBalance(raw, fallback) {
    const base = fallback || DEFAULT_BALANCE;
    const src = raw && typeof raw === 'object' ? raw : {};
    const cur = Number(src.currentBalance);
    const avail = Number(src.availableBalance);
    const curOk = src.currentBalance !== undefined && src.currentBalance !== null && src.currentBalance !== '' && Number.isFinite(cur);
    const availOk = src.availableBalance !== undefined && src.availableBalance !== null && src.availableBalance !== '' && Number.isFinite(avail);
    return {
      currentBalance: curOk ? round2(Math.max(0, cur)) : base.currentBalance,
      availableBalance: availOk ? round2(Math.max(0, avail)) : base.availableBalance,
      currency: typeof src.currency === 'string' && src.currency.trim() ? src.currency.trim().slice(0, 6) : base.currency,
      updatedAt: typeof src.updatedAt === 'string' && !Number.isNaN(Date.parse(src.updatedAt)) ? src.updatedAt : base.updatedAt,
    };
  }

  function readStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  function writeStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage unavailable (private mode / quota) */
    }
  }

  function loadLocalBalance() {
    const raw = readStorage(LS.balance, null);
    return normalizeBalance(raw, { ...DEFAULT_BALANCE });
  }

  function saveLocalBalance() {
    writeStorage(LS.balance, state.balance);
  }

  function loadTones() {
    const raw = readStorage(LS.tones, true);
    return raw !== false;
  }

  function loadRecents() {
    const raw = readStorage(LS.recents, []);
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((e) => e && typeof e === 'object' && typeof e.number === 'string' && typeof e.title === 'string' && typeof e.detail === 'string')
      .map((e) => ({
        id: String(e.id || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`),
        kind: e.kind === 'ussd' ? 'ussd' : 'call',
        number: e.number.slice(0, 32),
        title: e.title.slice(0, 60),
        detail: e.detail.slice(0, 90),
        ts: Number(e.ts) || Date.now(),
      }))
      .slice(0, MAX_RECENTS);
  }

  function saveRecents() {
    writeStorage(LS.recents, state.recents);
  }

  /* ---------------------------------------------------------------------- */
  /* State                                                                   */
  /* ---------------------------------------------------------------------- */

  const state = {
    screen: 'dialer', // 'dialer' | 'ussd' | 'call'
    tab: 'keypad', // 'keypad' | 'calls' | 'contacts'
    dialed: '',
    balance: loadLocalBalance(),
    mode: 'local', // 'server' | 'local'
    ussd: null, // { token, code, phase, ok, text, renderedKey }
    ussdToken: 0,
    call: null, // { number, contact, phase, connectedAt, connectTimer, tickTimer }
    recents: loadRecents(),
    tones: loadTones(),
    searchOpen: false,
    eventSource: null,
    broadcast: null,
  };

  /* ---------------------------------------------------------------------- */
  /* Key tones (DTMF via Web Audio)                                          */
  /* ---------------------------------------------------------------------- */

  let audioCtx = null;

  function playTone(key) {
    if (!state.tones) return;
    const pair = DTMF[key];
    if (!pair) return;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;
    try {
      if (!audioCtx) audioCtx = new AudioCtor();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      const now = audioCtx.currentTime;
      const gain = audioCtx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.085, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);
      gain.connect(audioCtx.destination);
      for (const freq of pair) {
        const osc = audioCtx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq;
        osc.connect(gain);
        osc.start(now);
        osc.stop(now + 0.19);
      }
    } catch {
      /* audio unavailable */
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Balance rendering & realtime sync                                       */
  /* ---------------------------------------------------------------------- */

  function renderBalance() {
    // The only place the balance is shown is the open *170# result screen,
    // which re-renders in place whenever the balance changes.
    if (state.ussd && state.ussd.phase === 'result' && state.ussd.ok && state.ussd.code === USSD_CODE) {
      renderUssd();
    }
  }

  function applyBalance(incoming, { force = false } = {}) {
    const next = normalizeBalance(incoming, state.balance);
    if (state.mode === 'server' && !force) {
      const nextT = Date.parse(next.updatedAt);
      const curT = Date.parse(state.balance.updatedAt);
      if (!Number.isNaN(nextT) && !Number.isNaN(curT) && nextT < curT) return false;
    }
    state.balance = next;
    if (state.mode === 'local') saveLocalBalance();
    renderBalance();
    return true;
  }

  function connectEvents() {
    if (state.eventSource) {
      try {
        state.eventSource.close();
      } catch {
        /* ignore */
      }
    }
    try {
      const es = new EventSource('/api/events');
      state.eventSource = es;
      es.addEventListener('balance', (ev) => {
        if (state.eventSource !== es) return;
        try {
          applyBalance(JSON.parse(ev.data));
        } catch {
          /* ignore malformed event */
        }
      });
    } catch {
      /* EventSource unavailable — the USSD response still reflects the latest balance */
    }
  }

  function enterLocalMode() {
    if (state.eventSource) {
      try {
        state.eventSource.close();
      } catch {
        /* ignore */
      }
      state.eventSource = null;
    }
    state.mode = 'local';
    saveLocalBalance();
    if (!state.broadcast && 'BroadcastChannel' in window) {
      try {
        state.broadcast = new BroadcastChannel('phonecall-balance-v1');
        state.broadcast.onmessage = (ev) => {
          const msg = ev.data;
          if (msg && msg.type === 'balance' && msg.balance) applyBalance(msg.balance);
        };
      } catch {
        state.broadcast = null;
      }
    }
  }

  async function initRealtime() {
    if (location.protocol === 'file:') {
      enterLocalMode();
      return;
    }
    try {
      const ctrl = new AbortController();
      // Allow plenty of time for a serverless cold start before falling back offline.
      const timer = setTimeout(() => ctrl.abort(), 5000);
      let res;
      try {
        res = await fetch('/api/balance', { cache: 'no-store', signal: ctrl.signal });
      } finally {
        clearTimeout(timer);
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data || typeof data.currentBalance !== 'number' || typeof data.availableBalance !== 'number') {
        throw new Error('Unexpected payload');
      }
      state.mode = 'server';
      state.balance = normalizeBalance(data, state.balance);
      renderBalance();
      connectEvents();
    } catch {
      enterLocalMode();
    }
  }

  async function requestUssd(code) {
    const ctrl = new AbortController();
    // Generous enough for a cold serverless invocation; local replies in milliseconds.
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch('/api/ussd', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
        cache: 'no-store',
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Screens & tabs                                                          */
  /* ---------------------------------------------------------------------- */

  function showScreen(name) {
    state.screen = name;
    const map = { dialer: el.viewDialer, ussd: el.viewUssd, call: el.viewCall };
    for (const key of Object.keys(map)) {
      const active = key === name;
      map[key].classList.toggle('is-active', active);
      map[key].setAttribute('aria-hidden', String(!active));
    }
    el.phone.dataset.theme = name === 'dialer' ? 'light' : 'dark';
    const bg = SCREEN_BG[name] || '#fdfdfd';
    document.documentElement.style.setProperty('--screen-bg', bg);
    // Tint iOS Safari's toolbars / the status bar area to match the active screen
    if (el.themeColor) el.themeColor.setAttribute('content', bg);
  }

  function setTab(tab) {
    if (!['keypad', 'calls', 'contacts'].includes(tab)) return;
    if (state.searchOpen) closeSearch();
    state.tab = tab;
    el.panels.forEach((panel) => panel.classList.toggle('is-active', panel.dataset.panel === tab));
    el.tabButtons.forEach((btn) => {
      const active = btn.dataset.tab === tab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    if (tab === 'calls') renderRecents();
  }

  /* ---------------------------------------------------------------------- */
  /* Dialer                                                                  */
  /* ---------------------------------------------------------------------- */

  const longPressState = new WeakMap();
  let nudgeTimer = 0;

  function renderDialer() {
    const value = state.dialed;
    el.dialNumber.textContent = value;
    el.dialDisplay.classList.toggle('has-value', value.length > 0);
    el.dialDisplay.classList.toggle('is-long', value.length > 13 && value.length <= 19);
    el.dialDisplay.classList.toggle('is-xlong', value.length > 19);
    el.backspaceBtn.tabIndex = value.length === 0 ? -1 : 0;
    el.backspaceBtn.setAttribute('aria-hidden', String(value.length === 0));
  }

  function nudgeDialDisplay() {
    el.dialDisplay.classList.remove('is-nudged');
    void el.dialDisplay.offsetWidth;
    el.dialDisplay.classList.add('is-nudged');
    clearTimeout(nudgeTimer);
    nudgeTimer = setTimeout(() => el.dialDisplay.classList.remove('is-nudged'), 360);
  }

  function appendKey(key) {
    if (state.screen !== 'dialer') return;
    if (key === '+') {
      if (state.dialed.length > 0) return;
      state.dialed = '+';
    } else {
      if (!/^[0-9*#]$/.test(key)) return;
      if (state.dialed.length >= MAX_DIAL_LENGTH) {
        nudgeDialDisplay();
        return;
      }
      state.dialed += key;
    }
    playTone(key === '+' ? '0' : key);
    haptic(6);
    renderDialer();
  }

  function backspace() {
    if (state.screen !== 'dialer' || state.dialed.length === 0) return;
    state.dialed = state.dialed.slice(0, -1);
    haptic(5);
    renderDialer();
  }

  function clearDialed() {
    if (state.screen !== 'dialer' || state.dialed.length === 0) return;
    state.dialed = '';
    haptic(8);
    renderDialer();
  }

  function attachLongPress(button, onLongPress) {
    if (!button) return;
    const lp = { timer: 0, clearTimer: 0, fired: false };
    longPressState.set(button, lp);
    const cancel = () => {
      if (lp.timer) {
        clearTimeout(lp.timer);
        lp.timer = 0;
      }
    };
    button.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      cancel();
      clearTimeout(lp.clearTimer);
      lp.fired = false;
      lp.timer = setTimeout(() => {
        lp.timer = 0;
        lp.fired = true;
        onLongPress();
        haptic(12);
      }, LONG_PRESS_MS);
    });
    const release = () => {
      cancel();
      if (lp.fired) {
        clearTimeout(lp.clearTimer);
        lp.clearTimer = setTimeout(() => {
          lp.fired = false;
        }, 700);
      }
    };
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    button.addEventListener('pointerleave', release);
    button.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  function consumeLongPress(button) {
    const lp = longPressState.get(button);
    if (lp && lp.fired) {
      lp.fired = false;
      clearTimeout(lp.clearTimer);
      return true;
    }
    return false;
  }

  function fillDialer(number) {
    const text = String(number).slice(0, MAX_DIAL_LENGTH);
    if (state.searchOpen) closeSearch();
    if (state.screen !== 'dialer') showScreen('dialer');
    setTab('keypad');
    state.dialed = text;
    renderDialer();
    haptic(6);
  }

  function dialNumber(number) {
    fillDialer(number);
    handleCallPress();
  }

  function handleCallPress() {
    if (state.screen !== 'dialer') return;
    if (state.searchOpen) closeSearch();
    const raw = state.dialed.replace(/\s+/g, '');
    if (!raw) {
      nudgeDialDisplay();
      haptic(4);
      return;
    }
    haptic(12);
    if (raw.startsWith('*') && raw.endsWith('#')) startUssd(raw);
    else startCall(state.dialed.trim());
  }

  /* ---------------------------------------------------------------------- */
  /* USSD flow                                                               */
  /* ---------------------------------------------------------------------- */

  function renderUssd() {
    const u = state.ussd;
    if (!u) return;
    if (u.phase === 'checking') {
      el.ussdChecking.hidden = false;
      el.ussdText.hidden = true;
      el.ussdText.dataset.ready = '0';
      el.ussdText.classList.remove('is-fresh');
      return;
    }
    el.ussdChecking.hidden = true;
    el.ussdText.hidden = false;

    const paintLines = (lines) => {
      el.ussdText.textContent = '';
      for (const line of lines) {
        const span = document.createElement('span');
        span.className = 'ussd-line';
        span.textContent = line;
        el.ussdText.appendChild(span);
      }
    };

    if (u.ok && u.code === USSD_CODE) {
      const lines = ussdLines(state.balance);
      const key = lines.join('\n');
      const changed = u.renderedKey !== key;
      u.renderedKey = key;
      el.ussdText.classList.remove('is-error');
      paintLines(lines);
      if (changed && u.phase === 'result' && el.ussdText.dataset.ready === '1') {
        // Live balance change while the result is on screen: soften pulse
        el.ussdText.classList.remove('is-fresh');
        void el.ussdText.offsetWidth; // restart the pulse animation
        el.ussdText.classList.add('is-fresh');
      }
      el.ussdText.dataset.ready = '1';
    } else {
      const text = String(u.text || 'Request failed. Please try again.');
      el.ussdText.classList.remove('is-fresh');
      el.ussdText.classList.add('is-error');
      if (u.renderedKey !== text) {
        u.renderedKey = text;
        paintLines(text.split('\n'));
      }
    }
  }

  function startUssd(code) {
    const token = ++state.ussdToken;
    state.ussd = { token, code, phase: 'checking', ok: null, text: '', renderedKey: undefined };
    showScreen('ussd');
    renderUssd();
    const startedAt = performance.now();

    (async () => {
      let result = null;
      if (state.mode === 'server') {
        try {
          result = await requestUssd(code);
        } catch {
          result = null;
        }
      }

      if (result && result.ok) {
        if (typeof result.currentBalance === 'number' && typeof result.availableBalance === 'number') {
          applyBalance({
            currentBalance: result.currentBalance,
            availableBalance: result.availableBalance,
            currency: result.currency,
            updatedAt: result.updatedAt,
          });
        }
      } else if (!result) {
        // Offline fallback (or server unreachable): use the latest known balance
        result = code === USSD_CODE
          ? { ok: true, code, text: ussdLines(state.balance).join(' ') }
          : { ok: false, code, text: 'Unable to complete the request. Please try again.' };
      }

      const remaining = USSD_MIN_DELAY - (performance.now() - startedAt);
      if (remaining > 0) await delay(remaining);
      if (state.screen !== 'ussd' || !state.ussd || state.ussd.token !== token) return;

      state.ussd.phase = 'result';
      state.ussd.ok = !!result.ok;
      state.ussd.code = code;
      state.ussd.text = typeof result.text === 'string' ? result.text : '';
      renderUssd();
      haptic(10);
    })();
  }

  function dismissUssd() {
    if (state.screen !== 'ussd') return;
    const finished = state.ussd;
    state.ussd = null; // invalidates any in-flight request
    if (finished && finished.phase === 'result') {
      if (finished.ok && finished.code === USSD_CODE) {
        addRecent({
          kind: 'ussd',
          number: USSD_CODE,
          title: USSD_CODE,
          detail: `Balance check · ${money(state.balance.currentBalance)}`,
        });
      } else {
        addRecent({ kind: 'ussd', number: finished.code || 'USSD', title: finished.code || 'USSD', detail: 'USSD request' });
      }
    }
    state.dialed = '';
    renderDialer();
    showScreen('dialer');
    setTab('keypad');
  }

  /* ---------------------------------------------------------------------- */
  /* Generic (simulated) calls                                               */
  /* ---------------------------------------------------------------------- */

  function findContact(number) {
    const norm = String(number).replace(/\s+/g, '');
    const digits = digitsOf(number);
    for (const contact of CONTACTS) {
      const cn = contact.number.replace(/\s+/g, '');
      if (cn === norm) return contact;
      if (cn.startsWith('*')) continue;
      if (digits.length >= 9 && digitsOf(contact.number) === digits) return contact;
    }
    return null;
  }

  function renderCallHeader() {
    const call = state.call;
    if (!call) return;
    if (call.contact) {
      el.callAvatar.textContent = initialsOf(call.contact.name);
      el.callName.textContent = call.contact.name;
      el.callNumber.textContent = call.number;
    } else {
      el.callAvatar.innerHTML = PHONE_GLYPH;
      el.callName.textContent = call.number;
      el.callNumber.textContent = '';
    }
  }

  function renderCallStatus() {
    const call = state.call;
    if (!call) return;
    el.callStatus.textContent = call.phase === 'active' ? formatDuration(Date.now() - call.connectedAt) : 'calling…';
  }

  function startCall(number) {
    const call = {
      number,
      contact: findContact(number),
      phase: 'calling',
      startedAt: Date.now(),
      connectedAt: 0,
      connectTimer: 0,
      tickTimer: 0,
    };
    state.call = call;
    renderCallHeader();
    renderCallStatus();
    showScreen('call');
    el.callBtn.classList.add('is-ringing');
    call.connectTimer = window.setTimeout(() => {
      if (state.call !== call) return;
      call.phase = 'active';
      call.connectedAt = Date.now();
      el.callBtn.classList.remove('is-ringing');
      renderCallStatus();
      call.tickTimer = window.setInterval(() => {
        if (state.call === call) renderCallStatus();
      }, 250);
    }, CALL_CONNECT_DELAY);
  }

  function endCall() {
    const call = state.call;
    if (!call) return;
    clearTimeout(call.connectTimer);
    clearInterval(call.tickTimer);
    state.call = null;
    el.callBtn.classList.remove('is-ringing');
    haptic(14);
    const connected = call.phase === 'active';
    const detail = connected ? `Outgoing · ${formatDuration(Date.now() - call.connectedAt)}` : 'Outgoing · Cancelled';
    addRecent({ kind: 'call', number: call.number, title: call.contact ? call.contact.name : call.number, detail });
    state.dialed = '';
    renderDialer();
    showScreen('dialer');
    setTab('keypad');
  }

  /* ---------------------------------------------------------------------- */
  /* Recents, contacts and search                                            */
  /* ---------------------------------------------------------------------- */

  function addRecent(entry) {
    state.recents.unshift({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ts: Date.now(),
      ...entry,
    });
    state.recents = state.recents.slice(0, MAX_RECENTS);
    saveRecents();
    renderRecents();
  }

  function recentTime(ts) {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    if (sameDay) return hhmm(d);
    return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`;
  }

  function renderRecents() {
    el.recentsList.textContent = '';
    for (const entry of state.recents) {
      const li = document.createElement('li');
      li.className = 'list-row';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'row-main';
      btn.setAttribute('aria-label', `Dial ${entry.title}`);

      const icon = document.createElement('span');
      icon.className = `row-icon${entry.kind === 'ussd' ? ' row-icon--ussd' : ''}`;
      icon.innerHTML = entry.kind === 'ussd' ? ICON_CODE : ICON_CALL_SM;

      const text = document.createElement('span');
      text.className = 'row-text';
      const title = document.createElement('span');
      title.className = 'row-title';
      title.textContent = entry.title;
      const sub = document.createElement('span');
      sub.className = 'row-sub';
      sub.textContent = entry.detail;
      text.append(title, sub);

      const meta = document.createElement('span');
      meta.className = 'row-meta';
      meta.textContent = recentTime(entry.ts);

      btn.append(icon, text, meta);
      btn.addEventListener('click', () => fillDialer(entry.number));
      li.appendChild(btn);
      el.recentsList.appendChild(li);
    }
    const has = state.recents.length > 0;
    el.recentsEmpty.hidden = has;
    el.clearCallsBtn.disabled = !has;
    el.clearCallsBtn.style.visibility = has ? 'visible' : 'hidden';
  }

  function renderContacts() {
    el.contactsList.textContent = '';
    for (const contact of CONTACTS) {
      const li = document.createElement('li');
      li.className = 'list-row';

      const main = document.createElement('button');
      main.type = 'button';
      main.className = 'row-main';
      main.setAttribute('aria-label', `Use ${contact.name}, ${contact.number}`);

      const avatar = document.createElement('span');
      avatar.className = 'avatar';
      avatar.style.setProperty('--av-bg', contact.bg);
      avatar.style.setProperty('--av-fg', contact.fg);
      avatar.textContent = initialsOf(contact.name);

      const text = document.createElement('span');
      text.className = 'row-text';
      const title = document.createElement('span');
      title.className = 'row-title';
      title.textContent = contact.name;
      const sub = document.createElement('span');
      sub.className = 'row-sub';
      sub.textContent = contact.note ? `${contact.number} · ${contact.note}` : contact.number;
      text.append(title, sub);
      main.append(avatar, text);
      main.addEventListener('click', () => fillDialer(contact.number));

      const callBtn = document.createElement('button');
      callBtn.type = 'button';
      callBtn.className = 'row-call';
      callBtn.setAttribute('aria-label', `Call ${contact.name}`);
      callBtn.innerHTML = ICON_CALL_BTN;
      callBtn.addEventListener('click', () => dialNumber(contact.number));

      li.append(main, callBtn);
      el.contactsList.appendChild(li);
    }
  }

  function makeSearchRow({ avatarClass, avatarHtml, avatarStyle, title, sub, onPick }) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'search-row';
    const avatar = document.createElement('span');
    avatar.className = avatarClass;
    if (avatarStyle) {
      avatar.style.setProperty('--av-bg', avatarStyle.bg);
      avatar.style.setProperty('--av-fg', avatarStyle.fg);
    }
    if (avatarHtml !== undefined) avatar.innerHTML = avatarHtml;
    else avatar.textContent = avatarStyle ? avatarStyle.text : '';
    const text = document.createElement('span');
    text.className = 'row-text';
    const t = document.createElement('span');
    t.className = 'row-title';
    t.textContent = title;
    const s = document.createElement('span');
    s.className = 'row-sub';
    s.textContent = sub;
    text.append(t, s);
    btn.append(avatar, text);
    btn.addEventListener('click', onPick);
    return btn;
  }

  function renderSearchResults(query) {
    const container = el.searchResults;
    container.textContent = '';
    const q = query.trim().toLowerCase();
    if (!q) {
      const hint = document.createElement('p');
      hint.className = 'search-hint';
      hint.textContent = 'Search contacts and recent calls.';
      container.appendChild(hint);
      return;
    }
    const compact = (s) => String(s).toLowerCase().replace(/\s+/g, '');
    const qc = compact(q);
    const contacts = CONTACTS.filter(
      (c) => c.name.toLowerCase().includes(q) || compact(c.number).includes(qc) || (c.note && c.note.toLowerCase().includes(q))
    );
    const recents = state.recents.filter(
      (r) => r.title.toLowerCase().includes(q) || r.number.toLowerCase().includes(q) || r.detail.toLowerCase().includes(q)
    );

    let sections = 0;
    if (contacts.length) {
      sections += 1;
      const h = document.createElement('div');
      h.className = 'search-section';
      h.textContent = 'Contacts';
      container.appendChild(h);
      for (const contact of contacts) {
        container.appendChild(
          makeSearchRow({
            avatarClass: 'avatar',
            avatarStyle: { bg: contact.bg, fg: contact.fg, text: initialsOf(contact.name) },
            title: contact.name,
            sub: contact.note ? `${contact.number} · ${contact.note}` : contact.number,
            onPick: () => fillDialer(contact.number),
          })
        );
      }
    }
    if (recents.length) {
      sections += 1;
      const h = document.createElement('div');
      h.className = 'search-section';
      h.textContent = 'Recent calls';
      container.appendChild(h);
      for (const entry of recents) {
        container.appendChild(
          makeSearchRow({
            avatarClass: `row-icon${entry.kind === 'ussd' ? ' row-icon--ussd' : ''}`,
            avatarHtml: entry.kind === 'ussd' ? ICON_CODE : ICON_CALL_SM,
            title: entry.title,
            sub: entry.detail,
            onPick: () => fillDialer(entry.number),
          })
        );
      }
    }
    if (!sections) {
      const hint = document.createElement('p');
      hint.className = 'search-hint';
      hint.textContent = `No results for “${query.trim().slice(0, 40)}”`;
      container.appendChild(hint);
    }
  }

  function openSearch() {
    if (state.screen !== 'dialer' || state.searchOpen) return;
    state.searchOpen = true;
    el.searchOverlay.hidden = false;
    el.searchInput.value = '';
    renderSearchResults('');
    el.searchBtn.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(() => {
      el.searchOverlay.classList.add('is-open');
      el.searchInput.focus({ preventScroll: true });
    });
  }

  function closeSearch() {
    if (!state.searchOpen) return;
    state.searchOpen = false;
    el.searchOverlay.classList.remove('is-open');
    el.searchBtn.setAttribute('aria-expanded', 'false');
    el.searchInput.blur();
    setTimeout(() => {
      if (!state.searchOpen) el.searchOverlay.hidden = true;
    }, 180);
  }

  /* ---------------------------------------------------------------------- */
  /* Keyboard support                                                        */
  /* ---------------------------------------------------------------------- */

  function onKeyDown(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target;
    const tag = target && target.tagName ? target.tagName : '';
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || (target && target.isContentEditable);
    const key = e.key;

    if (typing) {
      if (key === 'Escape' && state.searchOpen) {
        e.preventDefault();
        closeSearch();
      }
      return;
    }

    const onButton = !!(target && typeof target.closest === 'function' && target.closest('button'));

    if (state.searchOpen) {
      if (key === 'Escape') {
        e.preventDefault();
        closeSearch();
      }
      return;
    }

    if (state.screen === 'ussd') {
      if (onButton && (key === 'Enter' || key === ' ')) return; // native Dismiss activation
      if (key === 'Escape' || key === 'Enter') {
        e.preventDefault();
        if (!e.repeat) dismissUssd();
      }
      return;
    }

    if (state.screen === 'call') {
      if (key === 'Escape') {
        e.preventDefault();
        if (!e.repeat) endCall();
      }
      return;
    }

    // Light view (dialer / calls / contacts / search)
    if (key === 'Escape') {
      if (state.tab !== 'keypad') {
        e.preventDefault();
        setTab('keypad');
      }
      return;
    }

    const isDigit = /^[0-9*#]$/.test(key);
    const isPlus = key === '+';
    const isBackspace = key === 'Backspace' || key === 'Delete';

    if (state.tab !== 'keypad') {
      // Typing a digit from Calls/Contacts jumps back to the keypad.
      if ((isDigit || isPlus) && !e.repeat) {
        e.preventDefault();
        setTab('keypad');
        appendKey(key);
      }
      return;
    }

    if (onButton && (key === 'Enter' || key === ' ')) return; // native button activation

    if (key === 'Enter') {
      e.preventDefault();
      if (!e.repeat) handleCallPress();
      return;
    }
    if (isBackspace) {
      e.preventDefault();
      if (e.shiftKey) clearDialed();
      else backspace();
      return;
    }
    if (isPlus) {
      e.preventDefault();
      if (!e.repeat) appendKey('+');
      return;
    }
    if (isDigit) {
      e.preventDefault();
      if (!e.repeat) appendKey(key);
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Clock & responsive layout                                               */
  /* ---------------------------------------------------------------------- */

  function updateClock() {
    el.statusTime.textContent = hhmm(new Date());
  }

  /*
   * Scale the phone to the space the .app container actually has on screen.
   * Measuring .app (fixed, 100dvh) instead of window.innerHeight keeps the
   * layout exact on iOS Safari, where the visible height changes as the
   * toolbars collapse and differs from innerHeight. Padding (safe-area insets
   * on notched iPhones) is subtracted so nothing sits under the notch or the
   * home indicator.
   */
  function layout() {
    const app = el.app;
    const appW = app.clientWidth || window.innerWidth || document.documentElement.clientWidth;
    const appH = app.clientHeight || window.innerHeight || document.documentElement.clientHeight;

    // Full-bleed phone UI on phones (portrait or on their side) and narrow windows;
    // framed bezel on tablets and desktop.
    const compact = appW <= COMPACT_MAX_WIDTH || (appH <= 540 && appW <= 1024);

    document.body.classList.toggle('compact', compact);
    document.body.classList.toggle('no-bezel', compact);

    // Read padding after toggling no-bezel so it reflects the active safe-area rules.
    const cs = getComputedStyle(app);
    const px = (v) => parseFloat(v) || 0;
    const availW = Math.max(1, appW - px(cs.paddingLeft) - px(cs.paddingRight));
    const availH = Math.max(1, appH - px(cs.paddingTop) - px(cs.paddingBottom));

    const raw = compact
      ? Math.min(availW / 414, availH / 896)
      : Math.min(availW / 438, availH / 920, 1.15);
    const scale = Math.max(0.2, Math.floor(raw * 10000) / 10000);
    document.documentElement.style.setProperty('--scale', String(scale));
  }

  function watchLayout() {
    let raf = 0;
    const schedule = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        layout();
      });
    };
    window.addEventListener('resize', schedule);
    window.addEventListener('orientationchange', () => {
      schedule();
      // iOS reports the final viewport size slightly after the event
      setTimeout(layout, 120);
      setTimeout(layout, 400);
    });
    window.addEventListener('pageshow', schedule);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', schedule);
    }
    if ('ResizeObserver' in window) {
      try {
        // Fires as iOS Safari's dynamic toolbar shows / hides (100dvh changes)
        new ResizeObserver(schedule).observe(el.app);
      } catch {
        /* ignore */
      }
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Events                                                                  */
  /* ---------------------------------------------------------------------- */

  function bindEvents() {
    el.keypad.addEventListener('click', (e) => {
      const btn = e.target.closest('button.key');
      if (!btn) return;
      if (consumeLongPress(btn)) {
        blurIfPointer(e);
        return;
      }
      blurIfPointer(e);
      appendKey(btn.dataset.key);
    });
    attachLongPress(keyZero, () => appendKey('+'));
    attachLongPress(el.backspaceBtn, clearDialed);

    el.backspaceBtn.addEventListener('click', (e) => {
      if (consumeLongPress(el.backspaceBtn)) return;
      blurIfPointer(e);
      backspace();
    });

    el.callBtn.addEventListener('click', (e) => {
      blurIfPointer(e);
      handleCallPress();
    });

    el.dismissBtn.addEventListener('click', (e) => {
      blurIfPointer(e);
      dismissUssd();
    });

    el.endCallBtn.addEventListener('click', (e) => {
      blurIfPointer(e);
      endCall();
    });

    el.tabButtons.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        blurIfPointer(e);
        setTab(btn.dataset.tab);
      });
    });

    el.searchBtn.addEventListener('click', (e) => {
      blurIfPointer(e);
      if (state.searchOpen) closeSearch();
      else openSearch();
    });

    el.searchCancel.addEventListener('click', (e) => {
      blurIfPointer(e);
      closeSearch();
    });

    el.searchInput.addEventListener('input', () => renderSearchResults(el.searchInput.value));
    el.searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const first = el.searchResults.querySelector('.search-row');
        if (first) first.click();
      }
    });

    el.clearCallsBtn.addEventListener('click', (e) => {
      blurIfPointer(e);
      state.recents = [];
      saveRecents();
      renderRecents();
    });

    document.addEventListener('keydown', onKeyDown);
    // iOS Safari only applies :active press styles when a touch listener exists
    document.addEventListener('touchstart', () => {}, { passive: true });
  }

  /* ---------------------------------------------------------------------- */
  /* Init                                                                    */
  /* ---------------------------------------------------------------------- */

  function init() {
    renderContacts();
    renderRecents();
    renderDialer();
    renderBalance();
    setTab('keypad');
    showScreen('dialer');
    bindEvents();
    layout();
    watchLayout();
    updateClock();
    setInterval(updateClock, 1000);
    initRealtime();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
