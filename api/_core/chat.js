import { systemPrompt, rulesOnly } from './prompt.js';
import { screen, clean, CANNED, LIMITS } from './guard.js';
import { complete, flagged } from './model.js';
import { readWatching, grouped } from './watching.js';

// one turn of the conversation: messages = [{ role: 'user'|'assistant', content }] ending with the visitor's.
// returns { reply, reason } where reason says which guard answered (null when the model did). used by api/chat.js and the evals
export async function respond(rawMessages, { watching } = {}) {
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
    // moderation and the reply run side by side (moderation would otherwise add its whole round trip);
    // a flagged message's reply is thrown away
    const [moderation, reply] = await Promise.all([
        flagged(messages[messages.length - 1].content),
        complete(system, recent).catch((e) => e),
    ]);
    if (moderation === 'care') return { reply: CANNED.care, reason: 'care' };
    if (moderation === 'block') return { reply: CANNED.flagged, reason: 'flagged' };
    if (reply instanceof Error) throw reply;
    return { reply: clean(reply, { firstReply, system: rulesOnly(system) }), reason: null };
}
