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

// POST { messages: [{ role, content, sig? }], conversation } → a stream of server-sent events:
//   { t: 'delta', d }        a piece of the reply, as the model writes it
//   { t: 'done', text, sig } the final reply (it wins over the pieces: a guardrail may have replaced them), signed
// guarded answers (spam, rate limits…) are a single 'done'
export default async function handler(req, res) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'method not allowed' });
    const { messages, conversation } = req.body || {};
    if (!Array.isArray(messages) || messages.length === 0 || messages.length > 200) return res.status(400).json({ error: 'bad request' });

    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' });
    const event = (data) => res.write(`data: ${JSON.stringify(data)}\n\n`);
    const finish = (text) => { event({ t: 'done', text, sig: signReply(text) }); res.end(); };

    if (!process.env.OPENAI_API_KEY || !process.env.CHAT_SECRET) { console.error('chat: missing OPENAI_API_KEY or CHAT_SECRET'); return finish(CANNED.down); }

    const visitor = clientKey(req);
    try {
        if (await limited(`chat:${visitor}`, 20, 600) || await limited(`chat-day:${visitor}`, 150, 86400)) return finish(CANNED.slow);
        if (await overDailyCap()) return finish(CANNED.closed);
    } catch { /* limiter down: let it through */ }

    try {
        const { reply, reason } = await respond(trusted(messages), { onDelta: (d) => event({ t: 'delta', d }), visitor, conversation });
        const last = messages[messages.length - 1];
        await logTurn(conversation, { visitor: String(last?.content || ''), reply, reason }).catch((e) => console.error('log', e.message));
        return finish(reply);
    } catch (e) {
        console.error('chat', e.message);
        return finish(CANNED.down);
    }
}
