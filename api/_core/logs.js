import { redis, hasRedis } from './redis.js';

// anonymised conversation logs, to see what visitors ask and where the narrator goes wrong.
// no ip, no identity: a random id per conversation (made by the browser), the messages, and which guard answered.
// everything expires after 30 days.
const DAYS = 30;
const TTL = DAYS * 86400;
const ID = /^[a-z0-9-]{8,64}$/i;

export async function logTurn(conversation, { visitor, reply, reason }) {
    if (!hasRedis || !ID.test(String(conversation || ''))) return;
    const now = Date.now();
    const key = `log:${conversation}`;
    await redis('RPUSH', key, JSON.stringify({ t: now, visitor: visitor.slice(0, 600), reply, reason }));
    await redis('EXPIRE', key, TTL);
    await redis('ZADD', 'logs', now, conversation);
    await redis('ZREMRANGEBYSCORE', 'logs', 0, now - TTL * 1000);
}

// the latest conversations, newest first
export async function readLogs(limit = 50) {
    const ids = (await redis('ZREVRANGE', 'logs', 0, limit - 1)) || [];
    const out = [];
    for (const id of ids) {
        const turns = ((await redis('LRANGE', `log:${id}`, 0, -1)) || []).map((t) => JSON.parse(t));
        if (turns.length) out.push({ id, turns });
    }
    return out;
}

// removes conversations from the logs: `which` is 'all' or a list of conversation ids
export async function deleteLogs(which) {
    const ids = which === 'all' ? ((await redis('ZRANGE', 'logs', 0, -1)) || []) : (which || []).filter((id) => ID.test(String(id)));
    for (const id of ids) {
        await redis('DEL', `log:${id}`);
        await redis('ZREM', 'logs', id);
    }
}
