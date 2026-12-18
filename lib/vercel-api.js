/**
 * Web-standard (fetch) handler for the Vercel Function in api/index.js.
 *
 *   GET  /api/health    -> service check
 *   GET  /api/balance   -> current balance snapshot
 *   POST /api/balance   -> update balance (streamed to clients over SSE)
 *   POST /api/ussd      -> run a USSD code (only *170# is supported)
 *   GET  /api/events    -> Server-Sent Events stream of balance updates
 *
 * vercel.json rewrites /api/:path* to /api/index?__path=:path*, so the route
 * is read from that query parameter. Direct /api/* requests (for example in a
 * local harness) fall back to the URL pathname.
 */

import {
  INVALID_MMI_TEXT,
  USSD_CODE,
  cleanAmount,
  defaultBalance,
  nextTimestamp,
  ussdText,
} from './balance.js';
import { store } from './store.js';

const JSON_TYPE = 'application/json; charset=utf-8';
const MAX_BODY_BYTES = 16 * 1024;

// Serverless streams are finite: close cleanly well before maxDuration (30 s
// in vercel.json) and let EventSource reconnect with the retry hint below.
// A fresh stream opens right after that 2.5 s retry delay, so updates are never
// more than a few seconds old even if one happens during the gap.
const STREAM_LIFETIME_MS = 20_000;
const HEARTBEAT_MS = 8_000;
const POLL_MS = store.kind === 'redis' ? 1_000 : 200;

function json(status, payload, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': JSON_TYPE, 'Cache-Control': 'no-store', ...headers },
  });
}

function errorJson(status, error, headers) {
  return json(status, { ok: false, error }, headers);
}

function methodNotAllowed(allow) {
  return new Response(null, { status: 405, headers: { Allow: allow } });
}

function storeFailure(err) {
  console.error('[api] balance store unavailable:', err?.message || err);
  return errorJson(503, 'Balance store unavailable');
}

async function readJson(request) {
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    throw Object.assign(new Error('Payload too large'), { status: 413 });
  }
  if (!text.trim()) return {};
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw Object.assign(new Error('Invalid JSON body'), { status: 400 });
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw Object.assign(new Error('Body must be a JSON object'), { status: 400 });
  }
  return data;
}

async function getBalance() {
  const stored = await store.read();
  return stored || defaultBalance();
}

function resolveRoute(request) {
  const url = new URL(request.url);
  const internal = url.searchParams.get('__path');
  const raw = internal !== null ? internal : url.pathname.replace(/^\/api\/?/, '');
  return raw.replace(/^\/+|\/+$/g, '');
}

async function handleBalance(request, method) {
  if (method === 'GET') {
    try {
      return json(200, await getBalance());
    } catch (err) {
      return storeFailure(err);
    }
  }
  if (method !== 'POST') return methodNotAllowed('GET, POST');

  let body;
  try {
    body = await readJson(request);
  } catch (err) {
    return errorJson(err.status || 400, err.message);
  }

  const patch = {};
  for (const field of ['currentBalance', 'availableBalance']) {
    if (body[field] !== undefined) {
      const value = cleanAmount(body[field]);
      if (value === null) {
        return errorJson(400, `${field} must be a number between 0 and 99,999,999.99`);
      }
      patch[field] = value;
    }
  }
  if (Object.keys(patch).length === 0) {
    return errorJson(400, 'Provide currentBalance and/or availableBalance.');
  }

  try {
    const current = await getBalance();
    const balance = { ...current, ...patch, updatedAt: nextTimestamp(current.updatedAt) };
    await store.write(balance);
    return json(200, { ok: true, balance });
  } catch (err) {
    return storeFailure(err);
  }
}

async function handleUssd(request) {
  let body;
  try {
    body = await readJson(request);
  } catch (err) {
    return errorJson(err.status || 400, err.message);
  }
  if (typeof body.code !== 'string' || !body.code.trim()) {
    return errorJson(400, 'code is required, e.g. "*170#".');
  }

  const code = body.code.replace(/\s+/g, '');
  if (code === USSD_CODE) {
    try {
      const balance = await getBalance();
      return json(200, {
        ok: true,
        code: USSD_CODE,
        text: ussdText(balance),
        ...balance,
      });
    } catch (err) {
      return storeFailure(err);
    }
  }
  return json(200, {
    ok: false,
    code: code.slice(0, 32),
    text: INVALID_MMI_TEXT,
  });
}

async function handleEvents(request) {
  let initial;
  try {
    initial = await getBalance();
  } catch (err) {
    return storeFailure(err);
  }

  const encoder = new TextEncoder();
  let closed = false;
  let pollTimer = null;
  let heartbeatTimer = null;
  let lifetimeTimer = null;
  let cleanup = () => {};

  const stream = new ReadableStream({
    start(controller) {
      const close = () => {
        if (closed) return;
        closed = true;
        clearTimeout(pollTimer);
        clearInterval(heartbeatTimer);
        clearTimeout(lifetimeTimer);
        request.signal?.removeEventListener('abort', close);
        try {
          controller.close();
        } catch {
          /* already closed or cancelled */
        }
      };
      cleanup = close;

      const send = (chunk) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          close();
        }
      };
      const sendBalance = (balance) => send(`event: balance\ndata: ${JSON.stringify(balance)}\n\n`);

      send('retry: 2500\n\n');
      sendBalance(initial);

      let lastSignature = JSON.stringify(initial);
      const poll = async () => {
        if (closed) return;
        try {
          const next = await getBalance();
          const signature = JSON.stringify(next);
          if (signature !== lastSignature) {
            lastSignature = signature;
            sendBalance(next);
          }
        } catch {
          /* transient store error: keep the stream open and try again */
        }
        if (!closed) pollTimer = setTimeout(poll, POLL_MS);
      };

      pollTimer = setTimeout(poll, POLL_MS);
      heartbeatTimer = setInterval(() => send(': ping\n\n'), HEARTBEAT_MS);
      lifetimeTimer = setTimeout(close, STREAM_LIFETIME_MS);

      request.signal?.addEventListener('abort', close, { once: true });
      if (request.signal?.aborted) close();
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}

export async function handleApi(request) {
  const method = (request.method || 'GET').toUpperCase();
  const route = resolveRoute(request);

  if (route === 'health') {
    if (method !== 'GET') return methodNotAllowed('GET');
    return json(200, {
      ok: true,
      service: 'phone-dialer',
      storage: store.kind,
      time: new Date().toISOString(),
    });
  }
  if (route === 'balance') return handleBalance(request, method);
  if (route === 'ussd') {
    if (method !== 'POST') return methodNotAllowed('POST');
    return handleUssd(request);
  }
  if (route === 'events') {
    if (method !== 'GET') return methodNotAllowed('GET');
    return handleEvents(request);
  }
  return errorJson(404, 'Unknown API endpoint');
}
