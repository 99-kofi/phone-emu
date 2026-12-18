/**
 * Zero-dependency server for the phone dialer demo.
 *
 *   GET  /api/health    -> service check
 *   GET  /api/balance   -> current balance snapshot
 *   POST /api/balance   -> update balance (broadcast instantly over SSE)
 *   POST /api/ussd      -> run a USSD code (only *170# is supported)
 *   GET  /api/events    -> Server-Sent Events stream of balance updates
 *   GET  /*             -> static files (index.html, styles.css, app.js, ...)
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'balance.json');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const USSD_CODE = '*170#';
const DEFAULT_BALANCE = Object.freeze({
  currentBalance: 555.14,
  availableBalance: 555.14,
  currency: 'GHS',
});

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/* ------------------------------------------------------------------ */
/* Balance state                                                       */
/* ------------------------------------------------------------------ */

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const isAmount = (n) => typeof n === 'number' && Number.isFinite(n);

function cleanAmount(value) {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (!isAmount(n) || n < 0 || n > 99_999_999.99) return null;
  return round2(n);
}

function normalizeStored(raw, fallback) {
  if (!raw || typeof raw !== 'object') return null;
  const current = cleanAmount(raw.currentBalance);
  const available = cleanAmount(raw.availableBalance);
  if (current === null || available === null) return null;
  return {
    currentBalance: current,
    availableBalance: available,
    currency: typeof raw.currency === 'string' && raw.currency.trim() ? raw.currency.trim().slice(0, 6) : fallback.currency,
    updatedAt: typeof raw.updatedAt === 'string' && !Number.isNaN(Date.parse(raw.updatedAt)) ? raw.updatedAt : new Date().toISOString(),
  };
}

function loadBalance() {
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    const balance = normalizeStored(parsed, DEFAULT_BALANCE);
    if (balance) return balance;
  } catch {
    /* first run or unreadable file -> fall back to defaults */
  }
  return { ...DEFAULT_BALANCE, updatedAt: new Date().toISOString() };
}

function persistBalance(balance) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${DATA_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(balance, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, DATA_FILE);
  } catch (err) {
    console.warn('[balance] could not persist to disk:', err.message);
  }
}

let balance = loadBalance();
persistBalance(balance);

function nextTimestamp(previous) {
  let now = Date.now();
  const prev = Date.parse(previous);
  if (!Number.isNaN(prev) && now <= prev) now = prev + 1;
  return new Date(now).toISOString();
}

/* ------------------------------------------------------------------ */
/* USSD formatting                                                     */
/* ------------------------------------------------------------------ */

function formatAmount(amount) {
  return Number(amount).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function ussdText(b) {
  return (
    `Current Balance: ${b.currency} ${formatAmount(b.currentBalance)}, ` +
    `Available Balance: ${b.currency} ${formatAmount(b.availableBalance)}`
  );
}

/* ------------------------------------------------------------------ */
/* SSE clients                                                         */
/* ------------------------------------------------------------------ */

const sseClients = new Set();

function writeEvent(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function broadcastBalance() {
  for (const res of sseClients) writeEvent(res, 'balance', balance);
}

const heartbeat = setInterval(() => {
  for (const res of sseClients) {
    try {
      res.write(': ping\n\n');
    } catch {
      sseClients.delete(res);
    }
  }
}, 20_000);
heartbeat.unref();

function handleEvents(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 2500\n\n');
  writeEvent(res, 'balance', balance);
  sseClients.add(res);
  req.on('close', () => sseClients.delete(res));
  res.on('error', () => sseClients.delete(res));
}

/* ------------------------------------------------------------------ */
/* HTTP helpers                                                        */
/* ------------------------------------------------------------------ */

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJson(req, limit = 16 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('Payload too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (!text) return resolve({});
      try {
        const data = JSON.parse(text);
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
          reject(Object.assign(new Error('Body must be a JSON object'), { status: 400 }));
          return;
        }
        resolve(data);
      } catch {
        reject(Object.assign(new Error('Invalid JSON body'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

/** Resolve a URL pathname to a file inside the project, or null if not allowed. */
function resolveStatic(pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (rel.includes('\0')) return null;
  rel = rel.replace(/\\/g, '/');
  if (rel === '/' || rel === '') rel = '/index.html';
  const segments = rel.split('/').filter(Boolean);
  if (segments.some((s) => s === '..' || s.startsWith('.'))) return null;
  if (segments[0] === 'data' || segments[0] === 'tests') return null;
  if (segments.length === 1 && ['server.js', 'package.json', 'package-lock.json'].includes(segments[0])) return null;

  const filePath = path.resolve(__dirname, ...segments);
  if (filePath !== __dirname && !filePath.startsWith(__dirname + path.sep)) return null;
  const ext = path.extname(filePath).toLowerCase();
  if (!MIME[ext]) return null;
  return filePath;
}

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }
  const filePath = resolveStatic(pathname);
  if (!filePath) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': 'no-cache',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath).on('error', () => res.destroy()).pipe(res);
  });
}

/* ------------------------------------------------------------------ */
/* API handlers                                                        */
/* ------------------------------------------------------------------ */

async function handleUpdateBalance(req, res) {
  let body;
  try {
    body = await readJson(req);
  } catch (err) {
    sendJson(res, err.status || 400, { ok: false, error: err.message });
    return;
  }

  const patch = {};
  for (const field of ['currentBalance', 'availableBalance']) {
    if (body[field] !== undefined) {
      const value = cleanAmount(body[field]);
      if (value === null) {
        sendJson(res, 400, { ok: false, error: `${field} must be a number between 0 and 99,999,999.99` });
        return;
      }
      patch[field] = value;
    }
  }
  if (Object.keys(patch).length === 0) {
    sendJson(res, 400, { ok: false, error: 'Provide currentBalance and/or availableBalance.' });
    return;
  }

  balance = { ...balance, ...patch, updatedAt: nextTimestamp(balance.updatedAt) };
  persistBalance(balance);
  broadcastBalance();
  sendJson(res, 200, { ok: true, balance });
}

async function handleUssd(req, res) {
  let body;
  try {
    body = await readJson(req);
  } catch (err) {
    sendJson(res, err.status || 400, { ok: false, error: err.message });
    return;
  }
  if (typeof body.code !== 'string' || !body.code.trim()) {
    sendJson(res, 400, { ok: false, error: 'code is required, e.g. "*170#".' });
    return;
  }

  const code = body.code.replace(/\s+/g, '');
  if (code === USSD_CODE) {
    sendJson(res, 200, {
      ok: true,
      code: USSD_CODE,
      text: ussdText(balance),
      ...balance,
    });
    return;
  }
  sendJson(res, 200, {
    ok: false,
    code: code.slice(0, 32),
    text: 'Invalid MMI code. Please check the code and try again.',
  });
}

/* ------------------------------------------------------------------ */
/* Server                                                              */
/* ------------------------------------------------------------------ */

const server = http.createServer((req, res) => {
  let pathname;
  try {
    pathname = new URL(req.url, 'http://localhost').pathname;
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad request');
    return;
  }

  if (pathname === '/api/health' && req.method === 'GET') {
    sendJson(res, 200, { ok: true, service: 'phone-dialer', time: new Date().toISOString() });
    return;
  }
  if (pathname === '/api/balance') {
    if (req.method === 'GET') {
      sendJson(res, 200, balance);
    } else if (req.method === 'POST') {
      handleUpdateBalance(req, res).catch((err) => sendJson(res, 500, { ok: false, error: err.message }));
    } else {
      res.writeHead(405, { Allow: 'GET, POST' });
      res.end();
    }
    return;
  }
  if (pathname === '/api/ussd') {
    if (req.method === 'POST') {
      handleUssd(req, res).catch((err) => sendJson(res, 500, { ok: false, error: err.message }));
    } else {
      res.writeHead(405, { Allow: 'POST' });
      res.end();
    }
    return;
  }
  if (pathname === '/api/events') {
    if (req.method === 'GET') {
      handleEvents(req, res);
    } else {
      res.writeHead(405, { Allow: 'GET' });
      res.end();
    }
    return;
  }
  if (pathname.startsWith('/api/')) {
    sendJson(res, 404, { ok: false, error: 'Unknown API endpoint' });
    return;
  }
  serveStatic(req, res, pathname);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Try: $env:PORT=3001; npm start`);
  } else {
    console.error('Server error:', err.message);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`Phone dialer running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log('Dial *170# and press the green call button to check the balance.');
});

function shutdown() {
  clearInterval(heartbeat);
  for (const res of sseClients) {
    try {
      res.end();
    } catch {
      /* ignore */
    }
  }
  sseClients.clear();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 800).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
