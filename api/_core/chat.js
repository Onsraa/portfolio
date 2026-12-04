import { systemPrompt, rulesOnly, GREETING } from './prompt.js';
import { screen, clean, canned, CANNED, LIMITS } from './guard.js';
import { stream, flagged } from './model.js';
import { readWatching, findWatching, FIND_WATCHING, counts } from './watching.js';
import { mailState, mailTurn, startFlow, stripMarks } from './mail.js';

// one turn of the conversation: messages = [{ role: 'user'|'assistant', content }] ending with the visitor's.
// returns { reply, reason } where reason says which guard answered (null when the model did). used by api/chat.js and the evals.
// onDelta(text): the reply's pieces as the model writes them (em dashes already turned into commas).
// the returned reply is the final word: if it differs from what was streamed (moderation, a leak, a link removed), it wins
// visitor/conversation: for the message flow's rate limit and inbox. deliver: false in the evals (nothing is sent)
export async function respond(rawMessages, { watching, onDelta, visitor, conversation, deliver = true } = {}) {
    const messages = rawMessages.slice(-LIMITS.turns * 2).map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: String(m.content || '').slice(0, 2000),
    }));
    if (!messages.length || messages[messages.length - 1].role !== 'user') throw new Error('the last message must be the visitor\'s');

    // leaving a message for teddy: the narrator asks for it, then for an email (no model involved; see mail.js)
    const mail = mailState(messages);
    if (mail) {
        const reply = await mailTurn(mail, messages[messages.length - 1].content, { visitor, conversation, deliver });
        if (reply) return { reply, reason: 'mail' };
    }

    const blocked = screen(messages);
    if (blocked) return { reply: canned(blocked), reason: blocked };

    // the whole list stays on the server; the narrator gets the totals and searches it with find_watching.
    // `watching` (evals): { films, series } with titles, turned into the same shape as the stored list
    const items = watching
        ? [...watching.films.map((f) => ({ ...f, kind: 'film' })), ...watching.series.map((s) => ({ ...s, kind: 'series' }))]
        : await readWatching().catch(() => []);
    const system = systemPrompt({ totals: counts(items) });
    const recent = messages.slice(-LIMITS.keep).map((m) => ({ ...m, content: stripMarks(m.content).slice(0, LIMITS.chars) }));
    const firstReply = !messages.some((m) => m.role === 'assistant');
    // the greeting opens every conversation, so the first message reads as an answer to it ("teddy" = they want teddy)
    if (messages.length <= LIMITS.keep) recent.unshift({ role: 'assistant', content: GREETING });
    // moderation and the reply run side by side; the reply streams meanwhile. if moderation flags the message,
    // the stream is stopped and its text is replaced by the guardrail line
    const stop = new AbortController();
    const moderation = flagged(messages[messages.length - 1].content).then((verdict) => { if (verdict) stop.abort(); return verdict; });
    const reply = await stream(system, recent, {
        tools: [FIND_WATCHING],
        runTool: async (name, args) => (name === 'find_watching' ? findWatching(items, args) : { error: 'unknown tool' }),
        signal: stop.signal,
        onDelta: (piece) => onDelta?.(piece.replace(/[—–]/g, ',').replace(/;/g, '.').replace(/[*`]/g, '')),
    }).catch((e) => e);
    const verdict = await moderation;
    if (verdict === 'care') return { reply: CANNED.care, reason: 'care' };
    if (verdict === 'block') return { reply: CANNED.flagged, reason: 'flagged' };
    if (reply instanceof Error) throw reply;
    // the model may choose silence: {{ignore}} (a visitor who keeps insulting after the clap back)
    if (/\{\{\s*ignore\s*\}\}/.test(reply)) return { reply: CANNED.ignored, reason: 'ignored' };
    // the model starts the message flow with {{mail}} or {{mail|the message}}, maybe after a few words of its own
    const start = reply.match(/\{\{\s*mail\s*(?:\|([\s\S]*?))?\}\}/);
    if (start) {
        const before = clean(reply.slice(0, start.index), { firstReply, system: rulesOnly(system) }).replace(/^no signal.*$/, '').trim();
        return { reply: await startFlow({ before, message: start[1] || '', visitorText: messages[messages.length - 1].content, visitor, conversation, deliver }), reason: 'mail' };
    }
    return { reply: clean(reply, { firstReply, system: rulesOnly(system) }), reason: null };
}
