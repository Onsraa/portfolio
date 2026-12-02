// openai calls. OPENAI_MODEL overrides the chat model; OPENAI_BASE_URL is only for local tests against a fake server.
export const MODEL = process.env.OPENAI_MODEL || 'gpt-6-luna';
const BASE = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';

async function openai(path, body, timeoutMs) {
    const r = await fetch(`${BASE}/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),   // never hang the function on a slow api
    });
    if (!r.ok) throw new Error(`openai ${path} ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return r.json();
}

// maxTokens is generous on purpose: reasoning models spend part of it thinking before they write anything.
// the reply itself stays short because the prompt says so
export async function complete(system, messages, { model = MODEL, maxTokens = 2000 } = {}) {
    const data = await openai('chat/completions', {
        model,
        max_completion_tokens: maxTokens,
        messages: [{ role: 'system', content: system }, ...messages],
    }, 15000);
    return String(data.choices?.[0]?.message?.content || '').trim();
}

// the same call, streamed: onDelta(text) gets each piece as the model writes it. returns the whole reply.
// `signal` lets the caller stop it (e.g. moderation flagged the message)
export async function stream(system, messages, { onDelta, signal, model = MODEL, maxTokens = 2000 } = {}) {
    const r = await fetch(`${BASE}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
        body: JSON.stringify({ model, max_completion_tokens: maxTokens, stream: true, messages: [{ role: 'system', content: system }, ...messages] }),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000),
    });
    if (!r.ok) throw new Error(`openai stream ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const decoder = new TextDecoder();
    let buffer = '', full = '';
    for await (const chunk of r.body) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) {
            if (!line.startsWith('data: ') || line === 'data: [DONE]') continue;
            const piece = JSON.parse(line.slice(6)).choices?.[0]?.delta?.content;
            if (piece) { full += piece; onDelta?.(piece); }
        }
    }
    return full.trim();
}

// openai's free moderation check on the visitor's message. plain rudeness ("harassment") is let through:
// the narrator answers that itself ("lock in and go to work."). only the serious categories are blocked
// self-harm is not blocked like abuse: it returns 'care', and the visitor gets a humane answer with a helpline.
// returns 'care', 'block', or null
const LET_THROUGH = new Set(['harassment']);
export async function flagged(text) {
    try {
        const data = await openai('moderations', { model: 'omni-moderation-latest', input: text }, 4000);
        const hits = Object.entries(data.results?.[0]?.categories || {}).filter(([name, hit]) => hit && !LET_THROUGH.has(name)).map(([name]) => name);
        if (hits.some((name) => name.startsWith('self-harm'))) return 'care';
        return hits.length ? 'block' : null;
    } catch {
        return null;   // moderation down: don't block the conversation, the prompt still guards
    }
}
