// pages the chat can unlock. in a reply the ai wraps a few words as [[key|words]] (or just [[key]]),
// and those words become a link to the page.
// keep this list in sync with the hidden pages described in the system prompt in api/chat.js
export const HIDDEN_PAGES = {
    watching: { path: '/watching', label: 'what he watches' },
};

// outside links the narrator may give by name (it never writes a url). keep in sync with LINKS in api/_core/pages.js
export const LINKS = {
    linkedin: 'https://www.linkedin.com/in/teddy-truong',
    github: 'https://github.com/onsraa',
    dressyou: 'https://dressyouapp.com',
    tamsir: 'https://www.linkedin.com/in/tamsirdebris',
    cressey: 'https://github.com/Onsraa/cressey',
    mafis: 'https://github.com/stasis-industries/mafis',
};

const TOKEN = /\[\[(\w+)(?:\|([^\]]+))?\]\]/g;

// turns a raw reply into the plain text to type and the character ranges that are links
// pages opened from the chat are remembered (this browser only); a hidden page opened any other way asks for the key
const KEY = 'unlocked';
export function unlock(path) {
    try { localStorage.setItem(KEY, JSON.stringify([...new Set([...unlockedPaths(), path])])); } catch { /* private mode: only this visit */ }
    sessionUnlocked.add(path);
}
const sessionUnlocked = new Set();
function unlockedPaths() {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
}
export const isUnlocked = (path) => sessionUnlocked.has(path) || unlockedPaths().includes(path);

export function parseReply(raw) {
    let text = '';
    const links = [];
    let at = 0;
    for (const match of raw.matchAll(TOKEN)) {
        text += raw.slice(at, match.index);
        const page = HIDDEN_PAGES[match[1]];
        const href = LINKS[match[1]];
        const words = match[2] ?? page?.label ?? match[1];
        if (page) links.push({ start: text.length, end: text.length + words.length, path: page.path });
        else if (href) links.push({ start: text.length, end: text.length + words.length, href });
        text += words;
        at = match.index + match[0].length;
    }
    text += raw.slice(at);
    // {{…}} markers belong to the message flow (see api/_core/mail.js): never shown
    // list items written "- " or "• " are shown as "· " (same length, so link positions don't move)
    const shown = text.replace(/\{\{[^}]*\}\}/g, '').replace(/^([ \t]*)[-•] /gm, '$1· ').replace(/\s+$/, '');
    return { text: shown, links };
}
