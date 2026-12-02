import { createHash } from 'node:crypto';

// upstash redis over its rest api (no dependency). vercel's marketplace integration sets KV_REST_API_URL / KV_REST_API_TOKEN;
// a direct upstash setup uses UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN. both work.
const URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

export const hasRedis = Boolean(URL && TOKEN);

// runs one command, e.g. redis('GET', 'key'); returns its result
export async function redis(...command) {
    if (!hasRedis) throw new Error('redis is not configured');
    const r = await fetch(URL, {
        method: 'POST',
        headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
        body: JSON.stringify(command),
    });
    const data = await r.json();
    if (!r.ok || data.error) throw new Error(data.error || `redis ${r.status}`);
    return data.result;
}

// fixed-window rate limit: true when `key` was hit more than `limit` times in the last `seconds`.
// falls back to memory (per serverless instance, best effort) when redis isn't configured
const local = new Map();
export async function limited(key, limit, seconds) {
    const bucket = `rl:${key}:${Math.floor(Date.now() / 1000 / seconds)}`;
    if (hasRedis) {
        const count = await redis('INCR', bucket);
        if (count === 1) await redis('EXPIRE', bucket, seconds);
        return count > limit;
    }
    const count = (local.get(bucket) || 0) + 1;
    local.set(bucket, count);
    return count > limit;
}

// the visitor's ip, hashed: rate limits need to tell visitors apart, nothing needs to know who they are
export function clientKey(req) {
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || 'unknown';
    return createHash('sha256').update(`${process.env.CHAT_SECRET || ''}:${ip}`).digest('base64url').slice(0, 22);
}
