import { redis, hasRedis, limited } from './redis.js';
import { complete } from './model.js';

// messages to teddy, left through the chat. the narrator asks for the message, then for an email, then it's delivered:
// kept in the /admin inbox and, when resend is set up (RESEND_API_KEY + MAIL_TO), forwarded by email.
//
// the conversation's state travels in hidden markers at the end of the narrator's lines, e.g. {{mail:message}}.
// those lines are signed (see signing.js), so a visitor can't forge a step. the chat never shows the markers.
// privacy: the chat never reads the inbox. the only message a visitor can ever see again is their own, carried in
// their own conversation's signed markers. only /admin reads the inbox.
export const MARK = /\{\{mail(?::(\w+)(?::([^}]*))?)?\}\}/;
export const stripMarks = (text) => String(text || '').replace(/\{\{[^}]*\}\}/g, '').trim();

const LINES = {
    askMessage: "go on. i'll carry it to him.",
    askEmail: 'and where should his answer find you?',
    badEmail: "that one won't find you. once more.",
    sent: "it's on its way. he reads everything.",
    changed: (m) => `changed. it now reads: “${m}”. where should his answer find you?`,
    draft: (m) => `you wrote: “${m}”. where should his answer find you?`,
    alreadySent: 'it has already left. i can carry a new one, if you want.',
    yours: (m) => `you wrote: “${m}”. it has already left.`,
    cancelled: 'the words stay with you.',
    tooMany: 'patience. he reads slower than you write.',
    failed: 'the message got lost on the way. try again later.',
};
const CANCEL = /^\s*(cancel|stop|never ?mind|nothing|forget it|no thanks?|annule|laisse tomber|rien)\b/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const enc = (m) => encodeURIComponent(m.slice(0, 1500));
const askEmailFor = (message) => `${LINES.askEmail} {{mail:email:${enc(message)}}}`;
const findEmail = (text) => (String(text).match(/[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}/i) || [])[0];

// the model asks to start the flow with {{mail}}, or {{mail|the message}} when the visitor already wrote it.
// `before`: what the model said first (e.g. "i can't book anything."), kept in front
export async function startFlow({ before = '', message = '', visitorText = '', visitor, conversation, deliver }) {
    // only an "i can't…" is kept in front: the narrator announcing the message itself would repeat the line that follows
    const lead = before && !/\b(message|write|reach|carry|email)\b/i.test(before) ? `${before} ` : '';
    const msg = message.trim();
    if (!msg) return `${lead}${LINES.askMessage} {{mail:message}}`;
    const email = findEmail(visitorText);
    if (email && EMAIL.test(email)) return `${lead}${await sendNow({ email, message: msg.replace(email, '').trim() || msg, visitor, conversation, deliver })}`;
    return `${lead}${askEmailFor(msg)}`;
}

async function sendNow({ email, message, visitor, conversation, deliver }) {
    if (!deliver) return `${LINES.sent} {{mail:sent:${enc(message)}}}`;
    if (visitor && await limited(`mail:${visitor}`, 3, 86400).catch(() => false)) return LINES.tooMany;
    try {
        await send({ email, message, conversation });
        return `${LINES.sent} {{mail:sent:${enc(message)}}}`;
    } catch (e) {
        console.error('mail', e.message);
        return LINES.failed;
    }
}

// what the visitor means, while their message waits for an email: an edit, a request to see it, or something else
async function readIntent(draft, text) {
    try {
        const out = await complete('you classify one reply in a message-sending flow. json only.', [{ role: 'user', content:
`a visitor is leaving a message. their draft: ${JSON.stringify(draft)}
we just asked for their email, and they answered: ${JSON.stringify(text)}
if they want to change the draft (fix, add, remove, rewrite, "change the price to 90$"), apply the change yourself and return {"action":"edit","message":"<the full new draft, in their words>"}.
if they want to see or reread their draft, return {"action":"show"}.
otherwise return {"action":"other"}.` }], { maxTokens: 1500 });
        return JSON.parse(out.replace(/^```(json)?|```$/g, '').trim());
    } catch {
        return { action: 'other' };
    }
}

// the step the conversation is in, read from the narrator's last line:
// null, { step: 'message' }, { step: 'email', message } or { step: 'sent', message }
export function mailState(messages) {
    const lastNarrator = [...messages].reverse().find((m) => m.role === 'assistant');
    const m = lastNarrator && String(lastNarrator.content).match(MARK);
    if (!m || !m[1]) return null;
    return { step: m[1], message: m[2] ? decodeURIComponent(m[2]) : '' };
}

// the narrator's answer during the flow (no model involved). `visitor` is the hashed ip, for the rate limit
// returns null when the narrator should answer normally (after a message was sent, for anything but the message)
export async function mailTurn(state, text, { visitor, conversation, deliver = true } = {}) {
    const said = String(text || '').trim();
    if (state.step === 'sent') {
        // it's gone: it can be shown back (it's theirs) but not changed. anything else goes back to the narrator
        if (/\b(modify|change|edit|update|correct|fix|cancel|unsend)\b/i.test(said)) return LINES.alreadySent;
        if (/\b(re-?read|show|see|what did i (write|send)|my (last )?(message|email))\b/i.test(said)) return LINES.yours(state.message);
        return null;
    }
    if (CANCEL.test(said)) return LINES.cancelled;
    if (state.step === 'message') {
        if (!said) return `${LINES.askMessage} {{mail:message}}`;
        // the email may come with the message ("hi teddy… my email is x@y.com"): then it leaves right away
        const email = findEmail(said);
        const rest = email ? said.replace(email, '').replace(/\b(my )?(e-?mail|address)( is)?\s*[:,-]?\s*$/i, '').trim() : said;
        if (email && rest.length >= 8) return sendNow({ email, message: rest, visitor, conversation, deliver });
        return askEmailFor(said);
    }
    if (state.step === 'email') {
        const email = findEmail(said);
        if (email && said.replace(/^mailto:/i, '').replace(/[<>.,]+$/, '').trim() === email) {
            return sendNow({ email, message: state.message, visitor, conversation, deliver });
        }
        const intent = await readIntent(state.message, said);
        if (intent.action === 'edit' && intent.message) return `${LINES.changed(intent.message.slice(0, 1500))} {{mail:email:${enc(intent.message)}}}`;
        if (intent.action === 'show') return `${LINES.draft(state.message)} {{mail:email:${enc(state.message)}}}`;
        if (email) return sendNow({ email, message: state.message, visitor, conversation, deliver });
        return `${LINES.badEmail} {{mail:email:${enc(state.message)}}}`;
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
