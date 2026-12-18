/**
 * Balance storage for the Vercel Function.
 *
 * On Vercel the filesystem is read-only and function instances are ephemeral,
 * so state lives either in:
 *
 *   1. Upstash Redis (shared across instances, survives cold starts) when the
 *      Vercel Marketplace integration is connected. It sets
 *      KV_REST_API_URL + KV_REST_API_TOKEN (older Vercel KV names) or
 *      UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN. We talk to its REST
 *      API with plain fetch, keeping the project dependency-free.
 *
 *   2. Module memory otherwise. That is enough for a demo deployment (the
 *      default balance is always GHS 555.14 and every request works), but
 *      updates only reach the warm instance that handled the POST and are
 *      reset on a cold start.
 *
 * The local server (server.js) keeps using data/balance.json instead.
 */

import { defaultBalance, normalizeStored } from './balance.js';

const KEY = 'phonecall:balance:v1';

function memoryStore() {
  let current = null;
  return {
    kind: 'memory',
    async read() {
      if (!current) current = defaultBalance();
      return current;
    },
    async write(balance) {
      current = balance;
    },
  };
}

function redisStore(url, token) {
  async function command(args) {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`Redis REST responded with HTTP ${res.status}`);
    const payload = await res.json().catch(() => null);
    if (!payload || payload.error) throw new Error(payload?.error || 'Invalid Redis REST response');
    return payload.result ?? null;
  }

  return {
    kind: 'redis',
    async read() {
      const raw = await command(['GET', KEY]);
      if (typeof raw !== 'string' || !raw) return null;
      try {
        return normalizeStored(JSON.parse(raw));
      } catch {
        return null;
      }
    },
    async write(balance) {
      await command(['SET', KEY, JSON.stringify(balance)]);
    },
  };
}

export function createStore(env = process.env) {
  const url = (env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN || '';
  if (url && token) return redisStore(url, token);
  return memoryStore();
}

export const store = createStore();
