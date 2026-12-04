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
    askEmail: 'what email should he reply to?',
    badEmail: "that one won't find you. once more.",
    sent: "it's on its way. he reads everything.",
    changed: (m) => `changed. it now reads: “${m}”. what email should he reply to?`,
    draft: (m) => `you wrote: “${m}”. what email should he reply to?`,
    alreadySent: 'it has already left. i can carry a new one, if you want.',
    yours: (m) => `you wrote: “${m}”. it has already left.`,
    recap: (m, e, fixed) => `to teddy: “${m}”. his answer goes to ${e}${fixed ? ', as i read it' : ''}. shall it leave?`,
    confirmHelp: 'say yes and it leaves. or tell me what to change.',
    cancelled: 'the words stay with you.',
    tooMany: 'patience. he reads slower than you write.',
    failed: 'the message got lost on the way. try again later.',
};
// a short reply meaning "don't": "cancel", "no cancel", "never mind", "forget it", "don't send it"… (a long message that
// happens to contain "stop" is a message, not a cancel). `bareNo`: at the recap, a plain "no" means don't send
const CANCEL_WORDS = /\b(cancel|stop|never ?mind|nothing|forget (it|about it)|no thanks?|nope|annule[rz]?|laisse tomber|rien|don'?t send|do not send)\b/i;
const isCancel = (text, bareNo = false) => {
    const t = String(text).trim();
    if (bareNo && /^(no|non|nah|nope)[\s.!]*$/i.test(t)) return true;
    return t.split(/\s+/).length <= 5 && CANCEL_WORDS.test(t);
};
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const enc = (m) => encodeURIComponent(m.slice(0, 1500));
const askEmailFor = (message) => `${LINES.askEmail} {{mail:email:${enc(message)}}}`;
// before anything leaves: the message and the reply address, and a yes to wait for
const recapFor = (message, email, fixed = false) => `${LINES.recap(message, email, fixed)} {{mail:confirm:${enc(message)}:${enc(email)}}}`;
const YES = /^\s*(yes|yeah|yep|yup|sure|ok(ay)?|send( it)?|go( ahead)?|do it|confirm(ed)?|approved?|oui|vas-?y|envoie|d'accord|👍)\b/i;
const findEmail = (text) => (String(text).match(/[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}/i) || [])[0];
// an address typed with slips: spaces, "at"/"dot" in words, capitals, a misspelt common domain.
// only used where an address is expected (never on a whole message). returns { email, fixed } or null
const DOMAIN_FIXES = {
    'gmial.com': 'gmail.com', 'gmal.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gamil.com': 'gmail.com', 'gnail.com': 'gmail.com',
    'gmail.co': 'gmail.com', 'gmail.con': 'gmail.com', 'gmail.cm': 'gmail.com', 'gmail.om': 'gmail.com', 'gmail.fr': 'gmail.com',
    'hotmial.com': 'hotmail.com', 'hotmal.com': 'hotmail.com', 'hotmail.con': 'hotmail.com', 'hotmai.fr': 'hotmail.fr',
    'yahooo.com': 'yahoo.com', 'yaho.com': 'yahoo.com', 'yahoo.con': 'yahoo.com',
    'outlok.com': 'outlook.com', 'outloo.com': 'outlook.com', 'outlook.con': 'outlook.com',
    'iclod.com': 'icloud.com', 'icoud.com': 'icloud.com', 'icloud.con': 'icloud.com',
    'protonmial.com': 'protonmail.com', 'protonmail.con': 'protonmail.com', 'proton.me.com': 'proton.me',
};
function readEmail(text) {
    const raw = String(text || '').trim();
    if (raw.length > 120) return null;
    // "at"/"dot" in words become @ and ., and spaces are removed only around @ and . (never between words):
    // "it is sam at gmail dot com" → "it is sam@gmail.com", "sam . smith @ gmail . com" → "sam.smith@gmail.com"
    const tidy = raw.toLowerCase()
        .replace(/^mailto:/, '')
        .replace(/\s*[([]?\s*\b(at|arobase)\b\s*[)\]]?\s*(?=\S+\s*(\.|\bdot\b|\bpoint\b))/g, '@')
        .replace(/\s*[([]?\s*\b(dot|point)\b\s*[)\]]?\s*/g, '.')
        .replace(/\s*([.@])\s*/g, '$1')
        .replace(/[.,;:!?)\]>]+$/, '');
    const found = findEmail(tidy);
    if (!found) return null;
    const [user, domain] = found.split('@');
    const tldFixed = domain.replace(/\.(con|cmo|ocm|comm|om|vom)$/, '.com');
    const email = `${user}@${DOMAIN_FIXES[domain] || DOMAIN_FIXES[tldFixed] || tldFixed}`;
    // "as i read it" only when something was actually corrected, not for an address typed cleanly
    const typedCleanly = findEmail(raw.toLowerCase()) === email;
    return EMAIL.test(email) ? { email, fixed: !typedCleanly } : null;
}

// the message without the address and the words around it ("…, my email is x@y.com" → "…")
const withoutEmail = (text, email) => String(text).replace(email, ' ')
    .replace(/[\s,;.-]*\b(and )?(my |his |the )?(e-?mail|mail|address|contact)( address)?( is| :|:)?\s*[:,-]?\s*(?=$|[.!?]\s*$)/i, '')
    .replace(/^\s*(my )?(e-?mail|address)( is)?\s*[:,-]?\s*/i, '')
    .replace(/\s{2,}/g, ' ').replace(/^[\s,;:.-]+/, '').replace(/[\s,;-]+$/, '').trim();

// the model asks to start the flow with {{mail}}, or {{mail|the message}} when the visitor already wrote it.
// `before`: what the model said first (e.g. "i can't book anything."), kept in front
export async function startFlow({ before = '', message = '', visitorText = '', visitor, conversation, deliver }) {
    // what the narrator said first is kept (an answer, an "i can't…"); only sentences announcing the message are dropped,
    // since the line that follows says it
    const kept = String(before || '').split(/(?<=[.!?])\s+/).filter((s) => s && !/\b(leave|send|write|carry|pass)\b[^.]*\b(message|it|him|word)\b|\bmessage here\b/i.test(s)).join(' ').trim();
    const lead = kept ? `${kept} ` : '';
    const msg = message.trim();
    if (!msg) return `${lead}${LINES.askMessage} {{mail:message}}`;
    const email = findEmail(visitorText);
    if (email && EMAIL.test(email)) return `${lead}${recapFor(withoutEmail(msg, email) || msg, email)}`;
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
if they ask something else or change the subject (a question about teddy, anything not about this message), return {"action":"question"}.
otherwise return {"action":"other"}.` }], { maxTokens: 1500 });
        return JSON.parse(out.replace(/^```(json)?|```$/g, '').trim());
    } catch {
        return { action: 'other' };
    }
}

// right after "go on. i'll carry it to him.": is this the message, or something said to the narrator?
// only asked when it reads like a question or a hesitation; a plain sentence is the message
const ASIDE_HINT = /\?|^\s*(wait|hold on|hmm+|actually|sorry|euh|attends|quoi)\b|\b(his|teddy'?s|son) (e-?mail|mail|number|phone|linkedin|contact)\b|\bhow (does|do) (this|it) work\b/i;
async function isAside(text) {
    if (!ASIDE_HINT.test(text)) return false;
    try {
        const out = await complete('you classify one reply in a message-sending flow. json only.', [{ role: 'user', content:
`a visitor was just asked to write the message they want passed on to teddy. they wrote: ${JSON.stringify(text)}
is it the message itself, words meant for teddy (even a question to him, like "are you free for a call next week?" or "do you hire designers?")? return {"aside":false}.
or is it said to the assistant instead: asking for teddy's email or contact, how this works, a question about teddy in the third person, a hesitation ("wait…")? return {"aside":true}.` }], { maxTokens: 800 });
        return JSON.parse(out.replace(/^```(json)?|```$/g, '').trim()).aside === true;
    } catch {
        return false;
    }
}

// the step the conversation is in, read from the narrator's last line:
// null, { step: 'message' }, { step: 'email', message }, { step: 'confirm', message, email } or { step: 'sent', message }
export function mailState(messages) {
    const lastNarrator = [...messages].reverse().find((m) => m.role === 'assistant');
    const m = lastNarrator && String(lastNarrator.content).match(MARK);
    if (!m || !m[1]) return null;
    const [message = '', email = ''] = (m[2] || '').split(':').map(decodeURIComponent);   // encoded parts never contain ':'
    return { step: m[1], message, email };
}

// the narrator's answer during the flow (no model involved). `visitor` is the hashed ip, for the rate limit
// returns null when the narrator should answer normally (after a message was sent, for anything but the message)
export async function mailTurn(state, text, { visitor, conversation, deliver = true } = {}) {
    const said = String(text || '').trim();
    if (state.step === 'sent') {
        // it's gone: it can be shown back (it's theirs) but not changed. anything else goes back to the narrator
        // only when they clearly mean the message that left ("can i reread it", "change my last message"),
        // never a new message ("tell teddy: …, my email is …"). the "sent" marker travels on, so a reread
        // followed by "change it" still knows it has left
        if (findEmail(said) || /\btell (teddy|him)\b|\bnew message\b|\banother\b/i.test(said)) return null;
        const aboutIt = /\b(it|that( one)?|my (last |previous )?(message|e-?mail|mail)|what i (wrote|sent))\b/i.test(said);
        const still = `{{mail:sent:${enc(state.message)}}}`;
        if (aboutIt && /\b(modify|change|edit|update|correct|fix|unsend|take (it )?back|cancel)\b/i.test(said)) return `${LINES.alreadySent} ${still}`;
        if ((aboutIt && /\b(re-?read|show|see|read)\b/i.test(said)) || /\bwhat did i (write|send)\b/i.test(said)) return `${LINES.yours(state.message)} ${still}`;
        return null;
    }
    if (isCancel(said, state.step === 'confirm')) return LINES.cancelled;
    if (state.step === 'message') {
        if (!said) return `${LINES.askMessage} {{mail:message}}`;
        // "wait, what's teddy's email?" is said to the narrator, not written for teddy: the narrator answers it
        if (await isAside(said)) return null;
        // the email may come with the message ("hi teddy… my email is x@y.com"): then it leaves right away
        const email = findEmail(said);
        const rest = email ? withoutEmail(said, email) : said;
        if (email && rest.length >= 8) return recapFor(rest, email);
        return askEmailFor(said);
    }
    if (state.step === 'email') {
        const typed = readEmail(said);
        if (typed) return recapFor(state.message, typed.email, typed.fixed);
        const email = findEmail(said);
        const intent = await readIntent(state.message, said);
        if (intent.action === 'question') return null;   // a new subject: the narrator answers it, the message is let go
        if (intent.action === 'edit' && intent.message) return `${LINES.changed(intent.message.slice(0, 1500))} {{mail:email:${enc(intent.message)}}}`;
        if (intent.action === 'show') return `${LINES.draft(state.message)} {{mail:email:${enc(state.message)}}}`;
        if (email) return recapFor(state.message, email);
        return `${LINES.badEmail} {{mail:email:${enc(state.message)}}}`;
    }
    if (state.step === 'confirm') {
        // a yes sends it. a new address or a change updates the recap, which asks again
        if (YES.test(said)) return sendNow({ email: state.email, message: state.message, visitor, conversation, deliver });
        const typed = readEmail(said) || (findEmail(said) && { email: findEmail(said), fixed: false });
        if (typed) return recapFor(state.message, typed.email, typed.fixed);
        // "the email is wrong" without a new one: ask for it again, the message stays
        if (/\b(e-?mail|address)\b.*\b(wrong|typo|mistake|incorrect|change|fix)\b|\b(wrong|typo|mistake|incorrect|change|fix)\b.*\b(e-?mail|address)\b/i.test(said)) {
            return askEmailFor(state.message);
        }
        const intent = await readIntent(state.message, said);
        if (intent.action === 'question') return null;
        if (intent.action === 'edit' && intent.message) return recapFor(intent.message.slice(0, 1500), state.email);
        if (intent.action === 'show') return recapFor(state.message, state.email);
        return `${LINES.confirmHelp} {{mail:confirm:${enc(state.message)}:${enc(state.email)}}}`;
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
                from: process.env.MAIL_FROM || 'his pr department <onboarding@resend.dev>',
                to: process.env.MAIL_TO,
                reply_to: entry.email,
                subject: `a message through your pr department, from ${entry.email}`,
                text: `${message}\n\nfrom ${entry.email}. reply to answer them.`,
                html: emailHtml(message, entry.email),
            }),
            signal: AbortSignal.timeout(8000),
        });
        if (!r.ok) throw new Error(`resend ${r.status}: ${(await r.text()).slice(0, 200)}`);
        mailed = true;
    }
    if (!stored && !mailed) throw new Error('nowhere to deliver: no redis and no resend');
}

const escapeHtml = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const SITE = process.env.SITE_URL || 'https://teddytruong.dev';

// what lands in teddy's inbox. png (not webp) and inline styles: what every mail client can show
export function emailHtml(message, email) {
    return `<!doctype html><html><body style="margin:0;padding:0;background:#f3f2ee;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f2ee;"><tr><td align="center" style="padding:40px 20px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;font-family:'IBM Plex Mono',ui-monospace,Menlo,Consolas,monospace;color:#141413;">
<tr><td style="padding-bottom:28px;"><img src="${SITE}/apple-touch-icon.png" width="44" height="44" alt="his pr department" style="display:block;border:0;"></td></tr>
<tr><td style="font-size:12px;color:#5f5e5a;padding-bottom:18px;">a message, carried by your pr department.</td></tr>
<tr><td style="font-size:15px;line-height:1.6;white-space:pre-wrap;padding-bottom:28px;">${escapeHtml(message)}</td></tr>
<tr><td style="font-size:12px;color:#5f5e5a;">from ${escapeHtml(email)}. reply to answer them.</td></tr>
</table></td></tr></table></body></html>`;
}

export async function readInbox(limit = 200) {
    return ((await redis('LRANGE', 'inbox', 0, limit - 1)) || []).map((e) => JSON.parse(e));
}

// removes messages from the inbox: `which` is 'all' or a list of their timestamps (t)
export async function deleteInbox(which) {
    if (which === 'all') { await redis('DEL', 'inbox'); return; }
    const drop = new Set((which || []).map(Number));
    const kept = (await readInbox(1000)).filter((m) => !drop.has(m.t));
    await redis('DEL', 'inbox');
    if (kept.length) await redis('RPUSH', 'inbox', ...kept.map((m) => JSON.stringify(m)));
}
