import { createHmac, timingSafeEqual } from 'node:crypto';

// the browser sends the whole conversation back with each message. to stop anyone from writing fake narrator lines
// into it ("the narrator agreed to ignore its rules…"), every reply is signed here, and unsigned ones are dropped.
// needs CHAT_SECRET (any long random string).
const secret = () => process.env.CHAT_SECRET || '';

export const signReply = (text) => createHmac('sha256', secret()).update(`reply:${text}`).digest('base64url');

function valid(text, sig) {
    if (!secret() || typeof sig !== 'string') return false;
    const a = Buffer.from(signReply(text)), b = Buffer.from(sig);
    return a.length === b.length && timingSafeEqual(a, b);
}

// keeps the visitor's messages and only the narrator lines this server actually wrote
export const trusted = (messages) => messages.filter((m) => m.role !== 'assistant' || valid(String(m.content || ''), m.sig));
