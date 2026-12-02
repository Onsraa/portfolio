import { redis, hasRedis, limited } from './redis.js';

// messages to teddy, left through the chat. the narrator asks for the message, then for an email, then it's delivered:
// kept in the /admin inbox and, when resend is set up (RESEND_API_KEY + MAIL_TO), forwarded by email.
//
// the conversation's state travels in hidden markers at the end of the narrator's lines, e.g. {{mail:message}}.
// those lines are signed (see signing.js), so a visitor can't forge a step. the chat never shows the markers.
export const MARK = /\{\{mail(?::(\w+)(?::([^}]*))?)?\}\}/;
export const stripMarks = (text) => String(text || '').replace(/\{\{[^}]*\}\}/g, '').trim();

const LINES = {
    askMessage: "go on. i'll carry it to him.",
    askEmail: 'and where should his answer find you?',
    badEmail: "that one won't find you. once more.",
    sent: "it's on its way. he reads everything.",
    cancelled: 'the words stay with you.',
    tooMany: 'patience. he reads slower than you write.',
    failed: 'the message got lost on the way. try again later.',
};
const CANCEL = /^\s*(cancel|stop|never ?mind|nothing|forget it|no thanks?|annule|laisse tomber|rien)\b/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// the start of the flow: what the narrator writes when the model asked for it with {{mail}}
export const startLine = () => `${LINES.askMessage} {{mail:message}}`;

// the step the conversation is in, read from the narrator's last line: null, { step: 'message' } or { step: 'email', message }
export function mailState(messages) {
    const lastNarrator = [...messages].reverse().find((m) => m.role === 'assistant');
    const m = lastNarrator && String(lastNarrator.content).match(MARK);
    if (!m || !m[1]) return null;
    return { step: m[1], message: m[2] ? decodeURIComponent(m[2]) : '' };
}

// the narrator's answer during the flow (no model involved). `visitor` is the hashed ip, for the rate limit
export async function mailTurn(state, text, { visitor, conversation, deliver = true } = {}) {
    const said = String(text || '').trim();
    if (CANCEL.test(said)) return LINES.cancelled;
    if (state.step === 'message') {
        if (!said) return `${LINES.askMessage} {{mail:message}}`;
        return `${LINES.askEmail} {{mail:email:${encodeURIComponent(said.slice(0, 1500))}}}`;
    }
    if (state.step === 'email') {
        const email = said.replace(/^mailto:/i, '').replace(/[<>.,;]+$/, '');
        if (!EMAIL.test(email)) return `${LINES.badEmail} {{mail:email:${encodeURIComponent(state.message)}}}`;
        if (!deliver) return LINES.sent;
        if (visitor && await limited(`mail:${visitor}`, 3, 86400).catch(() => false)) return LINES.tooMany;
        try {
            await send({ email, message: state.message, conversation });
            return LINES.sent;
        } catch (e) {
            console.error('mail', e.message);
            return LINES.failed;
        }
    }
    return LINES.cancelled;
}

async function send({ email, message, conversation }) {
    const entry = { t: Date.now(), email: email.slice(0, 200), message, conversation: conversation || null };
    let stored = false;
    if (hasRedis) {
        await redis('LPUSH', 'inbox', JSON.stringify(entry));
        await redis('LTRIM', 'inbox', 0, 999);
        stored = true;
    }
    let mailed = false;
    if (process.env.RESEND_API_KEY && process.env.MAIL_TO) {
        const r = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
            body: JSON.stringify({
                from: process.env.MAIL_FROM || 'the narrator <onboarding@resend.dev>',
                to: process.env.MAIL_TO,
                reply_to: entry.email,
                subject: `a message through the narrator, from ${entry.email}`,
                text: `${message}\n\n— ${entry.email}`,
            }),
            signal: AbortSignal.timeout(8000),
        });
        if (!r.ok) throw new Error(`resend ${r.status}: ${(await r.text()).slice(0, 200)}`);
        mailed = true;
    }
    if (!stored && !mailed) throw new Error('nowhere to deliver: no redis and no resend');
}

export async function readInbox(limit = 200) {
    return ((await redis('LRANGE', 'inbox', 0, limit - 1)) || []).map((e) => JSON.parse(e));
}
