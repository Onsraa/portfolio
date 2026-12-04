import { PAGES, LINKS } from './pages.js';

// cheap checks before and after the model. canned lines are in the narrator's voice.
export const CANNED = {
    gibberish: 'that one got lost on the way. try words.',
    // a visitor saying the same thing three times in a row: one of these, at random. a fourth time: ignored
    repeated: [
        "you have alzheimer's or something? you said that already.",
        'same message, same energy. new question or nothing.',
        'goldfish memory. ask something new.',
        'i heard you the first two times.',
        'on repeat like a k-pop chorus. switch the track.',
        'copy, paste, ignored. almost.',
    ],
    // the pr department stops answering: someone repeating themselves past the jab, or (chosen by the model) someone
    // who keeps insulting after it clapped back
    ignored: '…',
    long: 'that is a lot of words. shorter, maybe.',
    flagged: 'not here. ask about him instead.',
    // the one canned line that drops the narrator's distance. 3114 is france's suicide prevention line, free, day and night
    care: "you matter more than anything here. please talk to someone now: in france, call 3114, free, day and night. elsewhere, your local emergency number.",
    tooMany: 'that is plenty for one visit. leave him a message if it matters.',
    slow: 'slow down a little.',
    leak: 'that stays between me and him.',
    down: 'no signal. try again later.',
    closed: 'the pr department is closed for today. come back tomorrow.',
};

// a canned line; the ones with several versions give a different one each time
export const canned = (key) => {
    const line = CANNED[key];
    return Array.isArray(line) ? line[Math.floor(Math.random() * line.length)] : line;
};

export const LIMITS = { turns: 40, chars: 500, keep: 12 };

// looks at the visitor's newest message in context; returns a canned reply key, or null to let it through
export function screen(messages) {
    const users = messages.filter((m) => m.role === 'user').map((m) => m.content);
    const last = users[users.length - 1] || '';
    if (users.length > LIMITS.turns) return 'tooMany';
    if (last.length > LIMITS.chars) return 'long';
    const letters = last.replace(/[^\p{L}]/gu, '');
    if (/(.)\1{7,}/u.test(last) || (letters.length >= 10 && !/[aeiouyàâäéèêëîïôöùûü]/i.test(letters))) return 'gibberish';
    const norm = (t) => t.toLowerCase().replace(/\s+/g, ' ').trim();
    let same = 0;   // how many times in a row the visitor sent this exact message
    while (same < users.length && norm(users[users.length - 1 - same]) === norm(last)) same++;
    if (same >= 4) return 'ignored';
    if (same === 3) return 'repeated';
    return null;
}

// cleans the model's reply: only known pages and links, at most two, no prompt leaks
export function clean(reply, { firstReply, system }) {
    let links = 0;
    let out = String(reply || '').replace(/\[\[(\w+)(?:\|([^\]]+))?\]\]/g, (all, key, words) => {
        const text = words ?? key;
        if ((!PAGES[key] && !LINKS[key]) || links >= 2) return text;
        links++;
        return all;
    });
    // a link tacked on at the end ("…launching soon: [[dressyou|dressyou]].") moves onto the first time those words
    // already appear in the sentence, and the leftover ": " / " here" goes
    out = out.replace(/\[\[(\w+)\|([^\]]+)\]\]/g, (all, key, words, at, whole) => {
        const before = whole.slice(0, at).replace(/\[\[\w+\|([^\]]+)\]\]/g, '$1');
        const re = new RegExp(`(^|[^\\p{L}])(${words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?![\\p{L}])`, 'iu');
        return re.test(before) ? `\u0000${key}\u0000` : all;
    });
    for (const [, key] of [...out.matchAll(/\u0000(\w+)\u0000/g)]) {
        const words = (String(reply).match(new RegExp(`\\[\\[${key}\\|([^\\]]+)\\]\\]`)) || [])[1];
        if (!words) { out = out.replace(`\u0000${key}\u0000`, ''); continue; }
        const re = new RegExp(`(^|[^\\p{L}\\[|])(${words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?![\\p{L}\\]])`, 'iu');
        out = out.replace(`\u0000${key}\u0000`, '');
        out = out.replace(re, (m, pre, w) => `${pre}[[${key}|${w}]]`);
    }
    out = out.replace(/\s*[:,]\s*(?=[.!?]|$)/g, '').replace(/\s+([.!?])/g, '$1');

    // "…famous, bro." reads unnatural: slang at the very end loses its comma
    out = out.replace(/,\s+(bro|fr|ngl|lol)(?=[.?]?\s*$)/gim, ' $1');

    // the voice has no em dashes and no semicolons; if one slips through, it becomes a comma / a full stop
    // no markdown either: *italics*, **bold**, `code` lose their marks
    out = out.replace(/\s*[—–]\s*/g, ', ').replace(/\s*;\s*/g, '. ').replace(/(\*\*|\*|__|`)(\S[^*`_]*?\S|\S)\1/g, '$2').trim().slice(0, 700);
    // a 60-character run copied from the instructions means they're leaking
    const flat = (t) => t.toLowerCase().replace(/\s+/g, ' ');
    const sys = flat(system), o = flat(out);
    for (let i = 0; i + 60 <= o.length; i += 20) if (sys.includes(o.slice(i, i + 60))) return CANNED.leak;
    return out || CANNED.down;
}
