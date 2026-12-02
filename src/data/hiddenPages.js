// pages the chat can unlock. in a reply the ai wraps a few words as [[key|words]] (or just [[key]]),
// and those words become a link to the page.
// keep this list in sync with the hidden pages described in the system prompt in api/chat.js
export const HIDDEN_PAGES = {
    // gallery and projects are put aside for now (GalleryPage.jsx, ProjectsPage.jsx and their data are kept, unrouted)
    watching: { path: '/watching', label: 'what he watches' },
};

const TOKEN = /\[\[(\w+)(?:\|([^\]]+))?\]\]/g;

// turns a raw reply into the plain text to type and the character ranges that are links
export function parseReply(raw) {
    let text = '';
    const links = [];
    let at = 0;
    for (const match of raw.matchAll(TOKEN)) {
        text += raw.slice(at, match.index);
        const page = HIDDEN_PAGES[match[1]];
        const words = match[2] ?? page?.label ?? '';
        if (page) links.push({ start: text.length, end: text.length + words.length, path: page.path });
        text += words;
        at = match.index + match[0].length;
    }
    text += raw.slice(at);
    return { text: text.replace(/\s+$/, ''), links };
}
