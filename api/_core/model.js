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
// the reply, streamed, through openai's responses api (the one that lets the model reason AND use tools).
// onDelta(text) gets each piece as it's written. tools: the model may call them (a search); runTool answers, and
// the model carries on, still reasoning, until it has written its reply. `signal` stops it (moderation flagged the message)
export async function stream(system, messages, { onDelta, signal, tools, runTool, model = MODEL, maxTokens = 2000 } = {}) {
    const fnTools = (tools || []).map((t) => ({ type: 'function', name: t.function.name, description: t.function.description, parameters: t.function.parameters, strict: false }));
    let input = messages.map((m) => ({ role: m.role, content: m.content }));
    let previous = null;
    let full = '';
    for (let round = 0; round < 3; round++) {
        const r = await fetch(`${BASE}/responses`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
            body: JSON.stringify({
                model, instructions: system, input, stream: true, max_output_tokens: maxTokens,
                ...(previous ? { previous_response_id: previous } : {}),
                ...(fnTools.length && round < 2 ? { tools: fnTools } : {}),
            }),
            signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
        });
        if (!r.ok) throw new Error(`openai responses ${r.status}: ${(await r.text()).slice(0, 200)}`);
        const decoder = new TextDecoder();
        let buffer = '';
        const calls = [];
        for await (const chunk of r.body) {
            buffer += decoder.decode(chunk, { stream: true });
            const events = buffer.split('\n\n');
            buffer = events.pop();
            for (const e of events) {
                const line = e.split('\n').find((l) => l.startsWith('data: '));
                if (!line) continue;
                const ev = JSON.parse(line.slice(6));
                if (ev.type === 'response.output_text.delta' && ev.delta) { full += ev.delta; onDelta?.(ev.delta); }
                if (ev.type === 'response.output_item.done' && ev.item?.type === 'function_call') calls.push(ev.item);
                if (ev.type === 'response.completed' || ev.type === 'response.created') previous = ev.response?.id || previous;
                if (ev.type === 'response.failed' || ev.type === 'error') throw new Error(`openai responses: ${JSON.stringify(ev.response?.error || ev.error || ev).slice(0, 200)}`);
            }
        }
        if (!calls.length || !runTool) return full.trim();
        input = [];
        for (const c of calls) {
            let result;
            try { result = await runTool(c.name, JSON.parse(c.arguments || '{}')); } catch (e) { result = { error: e.message }; }
            input.push({ type: 'function_call_output', call_id: c.call_id, output: JSON.stringify(result) });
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
