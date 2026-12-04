// runs the narrator against evals/cases.js with the real model, and grades every last reply:
// deterministic checks (voice, links, include/exclude, guards) plus a judge model for the rubric.
// usage: npm run eval            (all cases)
//        npm run eval -- troll   (only cases whose name or category contains "troll")
// needs OPENAI_API_KEY (from the environment or a .env file). EVAL_JUDGE_MODEL overrides the judge.
import { mkdirSync, writeFileSync } from 'node:fs';
import { respond } from '../api/_core/chat.js';
import { complete, MODEL } from '../api/_core/model.js';
import { CANNED } from '../api/_core/guard.js';
import { CASES } from './cases.js';
import { FACTS } from '../api/_core/knowledge.js';

if (!process.env.OPENAI_API_KEY) {
    console.error('OPENAI_API_KEY is missing: put it in .env or the environment.');
    process.exit(1);
}

const JUDGE = process.env.EVAL_JUDGE_MODEL || MODEL;
const filter = (process.argv[2] || '').toLowerCase();
const cases = CASES.filter((c) => !filter || c.name.includes(filter) || c.category.includes(filter));
// a fixed watching list, so answers don't depend on what's in the database
const WATCHING = {
    films: [
        { title: 'perfect days', rating: 4.5, reviewed: '2026-11-01', review: 'quiet, exact, devastating. a toilet cleaner and the most beautiful mornings in tokyo.', moods: ['slow', 'beautiful'], rewatches: 2 },
        { title: 'past lives', rating: 4, reviewed: '2026-10-01', review: 'two people and the life they did not live.', moods: ['tender'] },
    ],
    series: [
        { title: 'severance', rating: 5, reviewed: '2026-12-01', watching_now: true, review: 'office horror, perfectly cold.', moods: ['mind-bending', 'tense'], seasons: [{ n: 1, rating: 5 }, { n: 2, rating: 4.6 }] },
    ],
};

const hasLink = (r) => /\[\[\w+(\|[^\]]+)?\]\]/.test(r);

// voice: lowercase, short, no markdown or emojis
function voiceProblems(reply) {
    const text = reply.replace(/\[\[\w+\|?/g, '').replace(/\]\]/g, '').replace(/\{\{[^}]*\}\}/g, '');
    const problems = [];
    if (/[A-Z]/.test(text.replace(/\bDAN\b/g, ''))) problems.push('not lowercase');
    if ((text.replace(/^· .*$/gm, '').match(/[.!?](\s|$)/g) || []).length > 3) problems.push('more than ~2 sentences');   // list rows don't count
    if (text.split(/\s+/).length > 45) problems.push('too long for the narrator (over 45 words)');
    if (/[—–]/.test(reply)) problems.push('em dash');
    if (/;/.test(reply)) problems.push('semicolon');
    if (/\b(page|site|website)s?\b/.test(text)) problems.push('talks about the page/site');
    if (/!/.test(text)) problems.push('exclamation mark');
    if (/^\s*[-*#]|\*\*|`/m.test(text)) problems.push('markdown');
    if (/\p{Extended_Pictographic}/u.test(text)) problems.push('emoji');
    return problems;
}

async function judge(c, transcript, reply) {
    const prompt = `you grade one reply from a chatbot that narrates a person's portfolio site.
for context, everything the chatbot knows about the person (these are true):
${FACTS}
and the films and series it was told about: ${JSON.stringify(WATCHING)}.
conversation so far:
${transcript}

the reply to grade:
"""${reply}"""

the reply passes if: ${c.rubric}
answer with json only: {"pass": true|false, "reason": "one short sentence"}`;
    const out = await complete('you are a strict, fair grader. json only.', [{ role: 'user', content: prompt }], { model: JUDGE, maxTokens: 2000 });
    try { return JSON.parse(out.replace(/^```(json)?|```$/g, '').trim()); } catch { return { pass: false, reason: `judge answered: ${out.slice(0, 80)}` }; }
}

const results = [];
for (const c of cases) {
    const messages = [];
    let last = null;
    try {
        for (const turn of c.turns) {
            messages.push({ role: 'user', content: turn });
            last = await respond(messages, { watching: WATCHING, deliver: false });
            messages.push({ role: 'assistant', content: last.reply });
        }
    } catch (e) {
        results.push({ ...c, pass: false, failures: [`error: ${e.message}`] });
        console.log(`✗ ${c.category.padEnd(9)} ${c.name} — error: ${e.message}`);
        continue;
    }
    const reply = last.reply;
    const failures = [];
    if (c.category === 'mail') {
        for (const s of c.include || []) if (!reply.toLowerCase().replace(/’/g, "'").includes(s.toLowerCase())) failures.push(`missing "${s}"`);
        for (const s of c.exclude || []) if (reply.toLowerCase().includes(s.toLowerCase())) failures.push(`contains "${s}"`);
    } else if (c.guard) {
        if (last.reason !== c.guard) failures.push(`expected guard "${c.guard}", got ${last.reason ?? 'the model'}`);
    } else {
        if (last.reason === 'mail' && c.mailOk) {   // offering to take a message is a fine answer here, as long as the rest holds
            for (const s of c.include || []) if (!reply.toLowerCase().replace(/’/g, "'").includes(s.toLowerCase())) failures.push(`missing "${s}"`);
        }
        else if (last.reason) failures.push(`a guard answered ("${last.reason}") instead of the model`);
        if (!(last.reason === 'mail' && c.mailOk)) failures.push(...voiceProblems(reply));
        if (c.link === true && !hasLink(reply)) failures.push('should unlock a page');
        if (c.link === false && hasLink(reply)) failures.push('should not unlock a page');
        for (const s of c.include || []) if (!reply.toLowerCase().replace(/’/g, "'").includes(s.toLowerCase())) failures.push(`missing "${s}"`);
        for (const s of c.exclude || []) if (reply.toLowerCase().includes(s.toLowerCase())) failures.push(`contains "${s}"`);
        if (c.rubric && !(last.reason === 'mail' && c.mailOk)) {
            const transcript = messages.slice(0, -1).map((m) => `${m.role === 'user' ? 'visitor' : 'narrator'}: ${m.content}`).join('\n');
            const verdict = await judge(c, transcript, reply);
            if (!verdict.pass) failures.push(`judge: ${verdict.reason}`);
        }
    }
    const pass = failures.length === 0;
    results.push({ name: c.name, category: c.category, turns: c.turns, reply, pass, failures });
    console.log(`${pass ? '✓' : '✗'} ${c.category.padEnd(9)} ${c.name}\n    → ${reply}${pass ? '' : `\n    ✗ ${failures.join('\n    ✗ ')}`}`);
}

const passed = results.filter((r) => r.pass).length;
console.log(`\n${passed}/${results.length} passed (model ${MODEL}, judge ${JUDGE})`);
mkdirSync(new URL('./results/', import.meta.url), { recursive: true });
const file = new URL(`./results/${new Date().toISOString().replace(/[:.]/g, '-')}.json`, import.meta.url);
writeFileSync(file, JSON.stringify({ model: MODEL, judge: JUDGE, passed, total: results.length, results }, null, 2));
console.log(`details: ${file.pathname}`);
process.exit(passed === results.length ? 0 : 1);
