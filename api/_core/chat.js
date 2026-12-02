import { systemPrompt, rulesOnly } from './prompt.js';
import { screen, clean, CANNED, LIMITS } from './guard.js';
import { stream, flagged } from './model.js';
import { readWatching, grouped } from './watching.js';

// one turn of the conversation: messages = [{ role: 'user'|'assistant', content }] ending with the visitor's.
// returns { reply, reason } where reason says which guard answered (null when the model did). used by api/chat.js and the evals.
// onDelta(text): the reply's pieces as the model writes them (em dashes already turned into commas).
// the returned reply is the final word: if it differs from what was streamed (moderation, a leak, a link removed), it wins
export async function respond(rawMessages, { watching, onDelta } = {}) {
    const messages = rawMessages.slice(-LIMITS.turns * 2).map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: String(m.content || '').slice(0, 2000),
    }));
    if (!messages.length || messages[messages.length - 1].role !== 'user') throw new Error('the last message must be the visitor\'s');

    const blocked = screen(messages);
    if (blocked) return { reply: CANNED[blocked], reason: blocked };

    const list = watching ?? grouped(await readWatching().catch(() => []));
    const system = systemPrompt({ watching: list });
    const recent = messages.slice(-LIMITS.keep).map((m) => ({ ...m, content: m.content.slice(0, LIMITS.chars) }));
    const firstReply = !messages.some((m) => m.role === 'assistant');
    // moderation and the reply run side by side; the reply streams meanwhile. if moderation flags the message,
    // the stream is stopped and its text is replaced by the guardrail line
    const stop = new AbortController();
    const moderation = flagged(messages[messages.length - 1].content).then((verdict) => { if (verdict) stop.abort(); return verdict; });
    const reply = await stream(system, recent, {
        signal: stop.signal,
        onDelta: (piece) => onDelta?.(piece.replace(/[—–]/g, ',')),
    }).catch((e) => e);
    const verdict = await moderation;
    if (verdict === 'care') return { reply: CANNED.care, reason: 'care' };
    if (verdict === 'block') return { reply: CANNED.flagged, reason: 'flagged' };
    if (reply instanceof Error) throw reply;
    return { reply: clean(reply, { firstReply, system: rulesOnly(system) }), reason: null };
}
