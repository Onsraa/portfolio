import { respond } from './_core/chat.js';
import { CANNED } from './_core/guard.js';
import { limited, clientKey, redis, hasRedis } from './_core/redis.js';
import { signReply, trusted } from './_core/signing.js';
import { logTurn } from './_core/logs.js';

// how many messages the whole site answers per day, all visitors together: a ceiling on the openai bill
const DAILY_CAP = Number(process.env.CHAT_DAILY_CAP || 2000);

async function overDailyCap() {
    if (!hasRedis) return false;
    const key = `chat-total:${new Date().toISOString().slice(0, 10)}`;
    const count = await redis('INCR', key);
    if (count === 1) await redis('EXPIRE', key, 2 * 86400);
    return count > DAILY_CAP;
}

// POST { messages: [{ role, content, sig? }], conversation } → { reply, sig }
// guarded answers come back as 200 with a canned line, so the chat simply shows them
export default async function handler(req, res) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'method not allowed' });
    const send = (status, reply) => res.status(status).json({ reply, sig: signReply(reply) });
    if (!process.env.OPENAI_API_KEY || !process.env.CHAT_SECRET) return send(500, CANNED.down);

    const { messages, conversation } = req.body || {};
    if (!Array.isArray(messages) || messages.length === 0 || messages.length > 200) return res.status(400).json({ error: 'bad request' });

    const visitor = clientKey(req);
    try {
        if (await limited(`chat:${visitor}`, 20, 600) || await limited(`chat-day:${visitor}`, 150, 86400)) return send(429, CANNED.slow);
        if (await overDailyCap()) return send(503, CANNED.closed);
    } catch { /* limiter down: let it through */ }

    try {
        const { reply, reason } = await respond(trusted(messages));
        const last = messages[messages.length - 1];
        await logTurn(conversation, { visitor: String(last?.content || ''), reply, reason }).catch((e) => console.error('log', e.message));
        return send(200, reply);
    } catch (e) {
        console.error('chat', e.message);
        return send(502, CANNED.down);
    }
}
