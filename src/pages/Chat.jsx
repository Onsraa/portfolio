import { Link } from '../router';
import { parseReply, unlock } from '../data/hiddenPages';
import { memory, forget } from '../data/chatMemory';
import Veil from './Veil';
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

const GREETING = 'hello. what do you want?';   // the server has the same line (api/_core/prompt.js): keep both the same
const SPEED = 38; // ms per character
const SLIDE = { duration: 550, easing: 'cubic-bezier(.22,.8,.24,1)' };   // a line changing side
const RISE = { duration: 220, easing: 'cubic-bezier(.2,.7,.3,1)' };      // lines going up; quick so a wrapped line being typed stays visible
// the only place that talks to the backend (api/chat.js). messages = [{ role, content, sig }]: the narrator's lines go
// back with the signature the server gave them. the reply streams: onDelta(piece) for each piece, then it resolves with
// the final { reply, sig } (which wins over the pieces: a guardrail may have replaced them).
// `npm run dev` has no /api, so it streams fake lines to try the interface; a production build calls the backend
const FAKE = [
    'interesting. i was early to that one too.',
    'teddy builds things before they have names. dressyou is the latest.',
    "he won two hackathons and a best paper award, but ask him about the v8 climb instead.",
    "i'm a placeholder. the real answers come once the backend is plugged in.",
];
let fakeIndex = 0;
const NO_SIGNAL = 'no signal. try again later.';

async function askAgent(messages, { onDelta }) {
    if (import.meta.env.DEV && !import.meta.env.VITE_REAL_API) {
        const asked = messages[messages.length - 1].content;
        // ask about films or series to see a hidden page being unlocked; say "flag" to see a guardrail replace a reply
        const reply = /movie|film|series|show|watch|cinema/i.test(asked) ? 'he has opinions about that. [[watching|here is what he watches]], judge for yourself.'
            : /love|like/i.test(asked) ? 'three things.\n- family\n- climbing\n- expensive gadgets and techwear'
            : FAKE[fakeIndex++ % FAKE.length];
        await new Promise((r) => setTimeout(r, 1500));
        for (const piece of reply.match(/.{1,4}/g)) { onDelta(piece); await new Promise((r) => setTimeout(r, 40)); }
        return { reply: /flag/.test(asked) ? 'not here. ask about him instead.' : reply };
    }
    if (!memory.conversation) memory.conversation = crypto.randomUUID();
    try {
        const r = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ messages, conversation: memory.conversation }),
        });
        if (!r.ok || !r.body) return { reply: (await r.json().catch(() => ({}))).reply || NO_SIGNAL };
        const decoder = new TextDecoder();
        const reader = r.body.getReader();
        let buffer = '';
        for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const events = buffer.split('\n\n');
            buffer = events.pop();
            for (const e of events) {
                if (!e.startsWith('data: ')) continue;
                const data = JSON.parse(e.slice(6));
                if (data.t === 'delta') onDelta(data.d);
                if (data.t === 'done') return { reply: data.text, sig: data.sig };
            }
        }
        return { reply: NO_SIGNAL };
    } catch {
        return { reply: NO_SIGNAL };
    }
}

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// the motion clock: whatever moves in the conversation (a line sliding, the whole thing rising) says for how long,
// and every typewriter holds still meanwhile. so the narrator always moves first, then writes, whatever the case
let stillUntil = 0;
const holdTyping = (ms) => { stillUntil = Math.max(stillUntil, performance.now() + ms); };
const moving = () => performance.now() < stillUntil;

// types `text` one character at a time. follow: the text keeps growing (a streamed reply), typing carries on from
// where it is; otherwise a new text starts over. instant: shown at once (a restored conversation)
function useTypewriter(text, { instant = false, follow = false } = {}) {
    const [n, setN] = useState(instant ? text.length : 0);
    const target = useRef(text.length);
    target.current = text.length;
    useEffect(() => { if (!follow) setN(instant ? text.length : 0); }, follow ? [] : [text, instant]);   // eslint-disable-line
    useEffect(() => {
        if (instant || reduced()) return undefined;
        const id = setInterval(() => { if (!moving()) setN((v) => (v >= target.current ? v : v + 1)); }, SPEED);
        return () => clearInterval(id);
    }, [instant]);
    const shown = instant || reduced() ? text.length : Math.min(n, text.length);
    return { n: shown, done: shown >= text.length };
}

function Caret() {
    return <span className="chat-caret" aria-hidden="true">|</span>;
}

// a line of the conversation; the inner span is what slides around
// portraits above messages: a lamb for the ai, a wolf for the visitor. it sits inside the moving span (so it slides
// and rises with the text) and is positioned out of the flow, so showing it never moves anything.
// `avatar`: false | 'static' | { delay } (fades in on its own)
function Line({ k, who, avatar = false, children }) {
    return (
        <p className={`chat-line chat-${who}`}>
            <span className="chat-text" data-k={k}>
                {avatar && (
                    <img className={`chat-avatar${avatar === 'static' ? '' : ' in'}`} src={who === 'user' ? '/wolf.webp' : '/lamb.webp'} width="108" height="120" alt="" aria-hidden="true"
                         style={avatar === 'static' ? undefined : { animationDelay: `${avatar.delay}ms` }} />
                )}
                {children}
            </span>
        </p>
    );
}

// one assistant line that types itself in
// text the ai is typing: each letter fades in from a blur as it appears.
// letters are grouped by word so lines still wrap between words. with `reserve`, the letters still to come
// are laid out invisibly, so the text types in place instead of moving
// how any narrator text is laid out: a line break starts a new line, and a line starting with "· " or "- " is a list
// item (hanging indent, see .chat-item). letters past `n` are laid out invisibly when `reserve` is on, so the text
// types in place. links are plain text until `live`, then turn into doors
function Typing({ text, n, caret, reserve, links = [], live = false, animate = true }) {
    const caretAt = caret ? n : -1;
    const letter = (i, ch) => {
        if (i < n) return <span key={i} className={animate ? 'chat-letter in' : 'chat-letter'}>{ch}</span>;
        return reserve ? <span key={i} className="chat-letter chat-ghost">{ch}</span> : null;
    };
    // words of text[start, end), each kept on one line
    const words = (start, end) => {
        const out = [];
        let i = start;
        for (const word of text.slice(start, end).split(/(?<= )/)) {
            const letters = [];
            for (const ch of word) {
                if (i === caretAt) letters.push(<Caret key="caret" />);
                const l = letter(i, ch);
                if (l) letters.push(l);
                i++;
            }
            if (letters.length) out.push(<span key={i} className="chat-word">{letters}</span>);
        }
        return out;
    };
    // text[start, end) with its links
    const segment = (start, end) => {
        const out = [];
        let at = start;
        for (const l of links) {
            if (l.end <= start || l.start >= end) continue;
            if (l.start > at) out.push(<Fragment key={at}>{words(at, l.start)}</Fragment>);
            const from = Math.max(l.start, start), to = Math.min(l.end, end);
            // a link is plain text while it types, and turns into a link once the whole reply is there
            // (same element throughout, so the change to blue is a transition, not a swap)
            const anchor = l.href
                // an outside link (linkedin, github…) opens in a new tab
                ? <a key={from} className={`chat-link${live ? ' live' : ''}`} href={l.href} target="_blank" rel="noopener noreferrer"
                     tabIndex={live ? 0 : -1} aria-disabled={!live} onClick={(e) => { if (!live) e.preventDefault(); }}>
                      {words(from, to)}
                  </a>
                : <Link key={from} className={`chat-link${live ? ' live' : ''}`} to={l.path}
                      tabIndex={live ? 0 : -1} aria-disabled={!live} onClick={(e) => { if (!live) e.preventDefault(); else unlock(l.path); }}>
                    {words(from, to)}
                </Link>;
            // the punctuation right after a link (". , : ?") stays on its line: link and tail share one unbreakable span
            let tail = to;
            while (tail < end && !/\s/.test(text[tail]) && !links.some((o) => o.start === tail)) tail++;
            out.push(tail > to
                ? <span key={from} className="chat-word">{anchor}{words(to, tail)}</span>
                : anchor);
            at = tail;
        }
        if (at < end) out.push(<Fragment key={at}>{words(at, end)}</Fragment>);
        return out;
    };
    const rows = [];
    let start = 0;
    for (;;) {
        const nl = text.indexOf('\n', start);
        rows.push([start, nl === -1 ? text.length : nl]);
        if (nl === -1) break;
        start = nl + 1;
    }
    return rows.map(([a, b], r) => {
        if (a > n && !reserve) return null;
        const item = /^\s*[·•-]\s/.test(text.slice(a, b));
        const last = r === rows.length - 1;
        return (
            <span key={a} className={`chat-row${item ? ' chat-item' : ''}`}>
                {segment(a, b)}
                {caretAt === b && (last || caretAt < text.length) && <Caret key="caret" />}
            </span>
        );
    });
}

// while the narrator thinks: one word, dramatic and literal, its letters going in and out of focus in a slow wave.
// it stands where the reply will be, with the lamb, and blurs out when the first words arrive
const THINKING = ['deliberating', 'contemplating', 'ruminating', 'pondering', 'brooding', 'musing', 'meditating',
    'considering', 'weighing', 'divining', 'conjuring', 'scheming', 'dwelling', 'reflecting'];
const THINKING_AFTER_MS = 650;   // quick answers never show one; and on the first send, the greeting has finished sliding
const THINKING_OUT_MS = 300;
let lastThinking = '';
function pickThinking() {
    const choices = THINKING.filter((t) => t !== lastThinking);
    lastThinking = choices[Math.floor(Math.random() * choices.length)];
    return lastThinking;
}

function Thinking({ k, word, leaving }) {
    return (
        <Line k={k} who="ai" avatar={{ delay: 0 }}>
            <span className={`chat-thinking${leaving ? ' out' : ''}`} aria-label={word}>
                {word.split('').map((ch, i) => <span key={i} className="chat-wave" style={{ animationDelay: `${i * 90}ms` }}>{ch}</span>)}
            </span>
        </Line>
    );
}

// a reply as it streams in. `complete`: nothing more is coming. `erasing`: a guardrail replaced it, it blurs out.
// `afterThought`: the lamb is already there (it came with the thinking word), so it doesn't fade in again
function Reply({ k, text, links, complete, erasing, onDone, afterThought }) {
    const { n, done: caughtUp } = useTypewriter(text, { follow: true });
    const done = complete && caughtUp;
    useEffect(() => { if (done) onDone?.(); }, [done, onDone]);
    // the whole reply is laid out from the start (invisible), so its lines are known before it types:
    // the conversation moves up once, then the letters fill in place without words jumping to the next line
    // the portrait comes in with the first letter
    return (
        <Line k={k} who="ai" avatar={afterThought ? 'static' : n > 0 && { delay: 0 }}>
            <span className={erasing ? 'chat-erasing' : undefined}><Typing text={text} n={n} caret={!done && !erasing} reserve links={links} live={done} /></span>
        </Line>
    );
}

// wraps text into lines of at most `cols` characters, breaking between words when it can
function wrap(text, cols) {
    const lines = [''];
    for (const word of text.split(/(?<= )/)) {   // each piece keeps its trailing space
        let w = word;
        while (w.length) {
            const cur = lines[lines.length - 1];
            if (cur.length + w.trimEnd().length <= cols) { lines[lines.length - 1] = cur + w; w = ''; }
            else if (cur.length === 0) { lines[lines.length - 1] = w.slice(0, cols); w = w.slice(cols); if (w) lines.push(''); }
            else lines.push('');
        }
    }
    return lines;
}

// the typing field. each line starts with the caret in the middle and the text growing to the left;
// once the text reaches the left edge it stays there and grows to the right with the caret.
// a new line starts again from the middle.
const LETTER_MS = 200;

// letters typed in fade in from a blur, deleted letters fade out the same way (the site's line-in effect, per letter).
// `resetKey` changes when a message is sent: the field empties at once, without fading every letter out.
function useLetters(text, resetKey) {
    const prev = useRef({ text, resetKey });
    const born = useRef([]);              // when each letter appeared
    const [ghosts, setGhosts] = useState([]);   // deleted letters still fading out
    const now = performance.now();
    if (prev.current.text !== text || prev.current.resetKey !== resetKey) {
        const old = prev.current.text;
        if (prev.current.resetKey !== resetKey) born.current = [];
        else if (text.length < old.length && old.startsWith(text)) {
            const gone = old.slice(text.length).split('').map((ch, i) => ({ id: `${now}-${i}`, ch }));
            queueMicrotask(() => setGhosts((g) => [...g, ...gone]));
            setTimeout(() => setGhosts((g) => g.filter((x) => !gone.includes(x))), LETTER_MS);
        }
        born.current = born.current.slice(0, text.length);
        for (let i = 0; i < text.length; i++) if (born.current[i] === undefined || text[i] !== old[i]) born.current[i] = now;
        prev.current = { text, resetKey };
    }
    const fresh = (i) => now - born.current[i] < LETTER_MS;
    return { fresh, ghosts };
}

// the typing field. each line starts with the caret in the middle and the text growing to the left;
// once the text reaches the left edge it stays there and grows to the right with the caret.
// a new line starts again from the middle.
function Field({ text, caret, idle, resetKey }) {
    const ref = useRef(null);
    const [cols, setCols] = useState(0);
    const { fresh, ghosts } = useLetters(text, resetKey);
    useLayoutEffect(() => {
        const el = ref.current;
        const measure = () => {
            const probe = el.querySelector('.chat-probe');
            const ch = probe.getBoundingClientRect().width / 10;
            const style = getComputedStyle(el);
            const inner = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
            setCols(Math.max(2, Math.floor(inner / ch) - 1));   // one column kept for the caret
        };
        measure();
        document.fonts?.ready.then(measure);   // the font may arrive after the first measure, with a different width
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    const lines = cols ? wrap(text, cols) : [text];
    const last = lines.length - 1;
    // a long draft never takes over the screen: only its last 3 lines show, the earlier ones fade out at the top
    const MAX_LINES = 3;
    const hidden = Math.max(0, lines.length - MAX_LINES);
    let start = 0;   // index in `text` of the current line's first letter
    return (
        <div className={`chat-field${idle ? ' idle' : ''}${hidden ? ' clipped' : ''}`} ref={ref} aria-hidden="true">
            <span className="chat-probe">0000000000</span>
            {lines.map((line, i) => {
                const from = start;
                start += line.length;
                if (i < hidden - 1) return null;   // one hidden line stays, faded, to show there's more above
                const shown = i === last ? line : line.trimEnd();
                return (
                    <div key={i} className="chat-field-line">
                        {shown.split('').map((ch, j) => (
                            <span key={from + j} className={fresh(from + j) ? 'chat-letter in' : 'chat-letter'}>{ch}</span>
                        ))}
                        {i === last && caret && <Caret />}
                        {i === last && ghosts.map((g) => <span key={g.id} className="chat-letter out">{g.ch}</span>)}
                    </div>
                );
            })}
        </div>
    );
}

// FLIP: after every render, each line that moved is slid from where it was; a line that just appeared fades in.
// the layout is built so one change means one move: the greeting slides left once, everything else only goes up.
function useSlide(scrollRef, flowRef, atBottom, lead) {
    const prev = useRef(null);
    const prevLead = useRef(lead);
    useLayoutEffect(() => {
        const sc = scrollRef.current;
        const flow = flowRef.current;
        if (!sc || !flow) return;
        const before = sc.scrollTop;
        if (atBottom.current) sc.scrollTop = sc.scrollHeight;
        const after = sc.scrollTop;
        const fr = flow.getBoundingClientRect();
        // the first frame and a re-centring of the box (resize) are not movements: record positions, animate nothing
        const first = prev.current === null || prevLead.current !== lead;
        prevLead.current = lead;
        const next = new Map();
        const moved = [];
        const fresh = [];
        flow.querySelectorAll('[data-k]').forEach((el) => {
            const t = getComputedStyle(el).transform;
            const m = new DOMMatrixReadOnly(t === 'none' ? undefined : t);   // what a running slide still adds
            const r = el.getBoundingClientRect();
            const x = r.left - fr.left - m.e;
            const y = r.top - fr.top - m.f;
            next.set(el.dataset.k, { x, y });
            if (first || reduced()) return;
            const p = prev.current.get(el.dataset.k);
            if (!p) { fresh.push(el); return; }
            const dx = p.x + m.e - x;
            const dy = (p.y + m.f - before) - (y - after);
            if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
            moved.push({ el, dx, dy });
        });
        // in order: what was already there moves first, then the new line fades in
        let wait = 0;
        moved.forEach(({ el, dx, dy }) => {
            const timing = Math.abs(dx) >= 0.5 ? SLIDE : RISE;
            wait = Math.max(wait, timing.duration * 0.8);
            holdTyping(timing.duration);   // nothing types while the conversation is moving
            el.getAnimations().forEach((an) => an.cancel());
            el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }], timing);
        });
        fresh.forEach((el) => el.animate(
            [{ opacity: 0, filter: 'blur(6px)' }, { opacity: 1, filter: 'blur(0)' }],
            { duration: 350, delay: wait, easing: 'ease-out', fill: 'backwards' },
        ));
        prev.current = next;
    });
}

export default function Chat({ onClose }) {
    // coming back from a hidden page: everything is as it was left, nothing types or animates again
    const [restored] = useState(() => memory.open && memory.history.length > 0);
    const [history, setHistory] = useState(() => (restored ? memory.history : []));   // { role, text }
    const [draft, setDraft] = useState(() => (memory.open ? memory.draft : ''));
    const [busy, setBusy] = useState(false);      // waiting for the answer
    const [typing, setTyping] = useState(!restored);   // an assistant line is still being typed
    const [closing, setClosing] = useState(false);
    const [thinking, setThinking] = useState(null);   // { word, leaving } while the narrator thinks
    const [lead, setLead] = useState(() => (restored ? memory.lead : 0));   // empty space above the greeting so it starts in the middle of the box
    const inputRef = useRef(null);
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);
    const boxRef = useRef(null);
    const scrollRef = useRef(null);
    const flowRef = useRef(null);
    // is the visitor scrolling right now (wheel, finger, keys)? set by the listeners below, read by onScroll
    const userScroll = useRef(false);
    useEffect(() => {
        const el = scrollRef.current;
        if (!el) return undefined;
        let idle;
        const on = () => { userScroll.current = true; clearTimeout(idle); };
        const offSoon = () => { clearTimeout(idle); idle = setTimeout(() => { userScroll.current = false; }, 600); };   // momentum after the finger lifts
        const wheel = () => { on(); offSoon(); };
        el.addEventListener('wheel', wheel, { passive: true });
        el.addEventListener('touchstart', on, { passive: true });
        el.addEventListener('touchend', offSoon, { passive: true });
        el.addEventListener('touchcancel', offSoon, { passive: true });
        const keys = (e) => { if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) wheel(); };
        window.addEventListener('keydown', keys);
        // the box changes size (keyboard, window): if it was following, it stays at the bottom
        const ro = new ResizeObserver(() => { if (atBottom.current) el.scrollTop = el.scrollHeight; });
        ro.observe(el);
        if (flowRef.current) ro.observe(flowRef.current);
        return () => {
            clearTimeout(idle); ro.disconnect(); window.removeEventListener('keydown', keys);
            el.removeEventListener('wheel', wheel); el.removeEventListener('touchstart', on);
            el.removeEventListener('touchend', offSoon); el.removeEventListener('touchcancel', offSoon);
        };
    }, []);
    const atBottom = useRef(restored ? memory.atBottom : true);   // follow new lines only if the visitor hasn't scrolled up to read
    const greeting = useTypewriter(GREETING, { instant: restored });
    const ready = greeting.done && !busy && !typing;

    // the greeting sits in the middle of the box and never moves vertically when the conversation starts:
    // new lines are added below it, and only once the box is full does everything go up
    useLayoutEffect(() => {
        const measure = () => {
            const greet = flowRef.current?.querySelector('.chat-line');
            if (boxRef.current && greet) {
                const gap = parseFloat(getComputedStyle(flowRef.current).rowGap) || 0;   // between the space and the greeting
                const value = Math.max(0, boxRef.current.clientHeight / 2 - greet.offsetHeight / 2 - gap);
                memory.lead = value;
                setLead(value);
            }
        };
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(boxRef.current);
        return () => ro.disconnect();
    }, []);

    // the chat is open: remember it, and what is in it, for when the visitor comes back from a hidden page
    useEffect(() => { memory.open = true; }, []);
    useEffect(() => { memory.history = history.filter((m) => m.complete !== false).map((m) => ({ ...m, fresh: false, erasing: false })); }, [history]);
    useEffect(() => { memory.draft = draft; }, [draft]);

    // back at the exact scroll position (runs before useSlide below, which would otherwise follow the bottom)
    useLayoutEffect(() => {
        if (restored && !memory.atBottom && scrollRef.current) scrollRef.current.scrollTop = memory.scrollTop;
    }, [restored]);

    // closing with esc ends the conversation
    const close = useCallback(() => {
        forget();
        if (reduced()) { onClose(); return; }
        setClosing(true);
        setTimeout(onClose, 400);
    }, [onClose]);

    // on phones the keyboard shrinks the visible area: the chat follows it, so what's being typed stays in view,
    // and gets the whole screen back when the keyboard closes
    // phones only report the new visible height once the keyboard has finished opening, so the chat would snap.
    // instead it starts sliding the moment the field is focused, as fast as the keyboard, towards the keyboard's
    // height (remembered from last time, else a guess), and the real value corrects it when it arrives
    useEffect(() => {
        const vv = window.visualViewport;
        if (!vv) return undefined;
        const root = document.documentElement.style;
        const set = (height, top = vv.offsetTop) => { root.setProperty('--vvh', `${height}px`); root.setProperty('--vvt', `${top}px`); };
        const fit = () => {
            const keyboard = window.innerHeight - vv.height;
            document.documentElement.classList.toggle('keyboard-open', keyboard > 120);
            if (keyboard > 120) { try { sessionStorage.setItem('keyboard-height', String(Math.round(keyboard))); } catch { /* fine */ } }
            set(vv.height);
        };
        const touch = window.matchMedia('(pointer: coarse)').matches;
        const input = inputRef.current;
        const opening = () => {
            if (!touch || window.innerHeight - vv.height > 120) return;   // keyboard already up
            let known = 0;
            try { known = Number(sessionStorage.getItem('keyboard-height')) || 0; } catch { /* fine */ }
            set(window.innerHeight - (known || Math.round(window.innerHeight * 0.4)), 0);
            document.documentElement.classList.add('keyboard-open');
        };
        const closing = () => { if (touch) { set(window.innerHeight, 0); document.documentElement.classList.remove('keyboard-open'); } };
        fit();
        vv.addEventListener('resize', fit);
        vv.addEventListener('scroll', fit);
        input?.addEventListener('focus', opening);
        input?.addEventListener('blur', closing);
        return () => {
            vv.removeEventListener('resize', fit);
            vv.removeEventListener('scroll', fit);
            input?.removeEventListener('focus', opening);
            input?.removeEventListener('blur', closing);
            document.documentElement.classList.remove('keyboard-open');
        };
    }, []);

    // the real input is invisible and always focused on a computer: the visitor just types. on a phone, a tap anywhere
    // would pop the keyboard and fight scrolling, so only the typing zone (the input laid over the field) opens it
    useEffect(() => {
        if (window.matchMedia('(pointer: coarse)').matches) return undefined;
        const focus = () => inputRef.current?.focus();
        focus();
        window.addEventListener('keydown', focus);
        window.addEventListener('click', focus);
        return () => { window.removeEventListener('keydown', focus); window.removeEventListener('click', focus); };
    }, []);

    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') close(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [close]);

    useEffect(() => { if (greeting.done) setTyping(false); }, [greeting.done]);
    useSlide(scrollRef, flowRef, atBottom, lead);

    const send = async () => {
        const text = draft.trim();
        if (!text || !ready) return;
        const next = [...history, { role: 'user', text }];
        atBottom.current = true;
        userScroll.current = false;
        setHistory(next);
        setDraft('');
        setBusy(true);
        const at = next.length;   // where the reply goes in the history
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        // one movement at a time: even an instant answer waits for the visitor's line to settle
        // (on the first send, for the greeting's slide to the left to finish)
        const settled = wait(history.length === 0 ? SLIDE.duration + 100 : 350);

        // the thinking word, if the answer takes a moment; it blurs out before the first words are written
        let shown = false;
        const showThinking = setTimeout(() => { shown = true; setThinking({ word: pickThinking(), leaving: false }); }, THINKING_AFTER_MS);
        let gate = null;   // resolves once the reply may be written (after the thinking word has gone)
        const open = () => gate ??= (async () => {
            await settled;
            clearTimeout(showThinking);
            if (shown) {
                setThinking((t) => t && { ...t, leaving: true });
                await wait(THINKING_OUT_MS);
            }
            setTyping(true);
        })();

        // only whole words are written while streaming (a half word would jump to the next line when it completes),
        // and never a half-written [[page|link]]
        const writable = (raw, complete) => {
            if (complete) return raw;
            let cut = raw.slice(0, raw.search(/\S*$/));
            const openLink = cut.lastIndexOf('[[');
            if (openLink > cut.lastIndexOf(']]')) cut = cut.slice(0, openLink);
            const openMark = cut.lastIndexOf('{{');
            if (openMark > cut.lastIndexOf('}}')) cut = cut.slice(0, openMark);
            return cut;
        };
        // the thinking word leaves in the same update the reply arrives in, so the lamb never blinks between them
        const put = (raw, extra) => { setThinking(null); setHistory((h) => {
            const copy = [...h];
            const prev = copy[at] || { role: 'assistant', fresh: true, afterThought: shown, version: 0 };
            copy[at] = { ...prev, raw, ...parseReply(writable(raw, extra.complete)), ...extra };
            return copy;
        }); };

        let streamed = '';
        const { reply, sig } = await askAgent(next.map((m) => ({ role: m.role, content: m.raw ?? m.text, sig: m.sig })), {
            onDelta: (piece) => {
                streamed += piece;
                const now = streamed;
                open().then(() => put(now, { complete: false }));
            },
        });
        if (!mounted.current) {   // the visitor left before the answer came: keep it for when they come back
            memory.history = [...memory.history, { role: 'assistant', raw: reply, sig, ...parseReply(reply) }];
            return;
        }
        await open();
        // the final reply wins. if its words differ from what streamed (a guardrail, a leak), the streamed text blurs out
        // and the final one is written from the start; if only a link was dropped, it simply settles
        if (streamed && parseReply(reply).text !== parseReply(streamed).text) {
            setHistory((h) => h.map((m, i) => (i === at ? { ...m, erasing: true } : m)));
            await wait(THINKING_OUT_MS);
            setHistory((h) => h.map((m, i) => (i === at ? { ...m, erasing: false, version: (m.version || 0) + 1 } : m)));
        }
        put(reply, { complete: true, sig });
        setBusy(false);
    };

    const last = history.length - 1;
    const started = history.length > 0;

    return (
        <div className={`chat${closing ? ' closing' : ''}${restored ? ' restored' : ''}`} role="dialog" aria-label="chat">
            <div className={`chat-box${started ? ' started' : ''}`} ref={boxRef}>
                {/* the conversation; its top and bottom edges blur and fade what scrolls under them */}
                <div className="chat-convo">
                    <div className="chat-scroll" ref={scrollRef} aria-live="polite"
                         onScroll={(e) => {
                             const el = e.currentTarget;
                             // only the visitor's own scrolling lets go of the bottom: a resize (keyboard, box), a slide
                             // or momentum from before a send must not stop the conversation from following
                             const near = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
                             if (near) atBottom.current = true;
                             else if (userScroll.current) atBottom.current = false;
                             memory.atBottom = atBottom.current;
                             memory.scrollTop = el.scrollTop;
                         }}>
                        <div className="chat-flow" ref={flowRef}>
                            {/* the space above the greeting that centres it; it shrinks as the conversation grows, so scrolling up
                                stops at the first line instead of an empty gap */}
                            <div className="chat-lead" style={{ height: lead }} aria-hidden="true" />
                            {/* the rest of the greeting is laid out but invisible, so it types in place instead of growing from the middle */}
                            {/* no portrait at first; it fades in once the greeting has slid to the left */}
                            <Line k="greet" who="ai" avatar={started && (restored ? 'static' : { delay: SLIDE.duration })}><Typing text={GREETING} n={greeting.n} caret={!greeting.done} reserve animate={!restored} /></Line>
                            {history.map((m, i) => (m.role === 'user'
                                ? <Line key={i} k={`m${i}`} who="user" avatar="static">{m.text}</Line>   /* fades in with the message */
                                : (
                                    <Fragment key={i}>
                                        {i === last && m.fresh
                                            ? <Reply key={m.version || 0} k={`m${i}`} text={m.text} links={m.links} complete={m.complete} erasing={m.erasing}
                                                     afterThought={m.afterThought || m.version > 0} onDone={() => setTyping(false)} />
                                            : <Line k={`m${i}`} who="ai" avatar="static"><Typing text={m.text} n={m.text.length} links={m.links} live animate={false} /></Line>}
                                    </Fragment>
                                )))}
                            {/* same key as the reply to come, so the reply takes its place instead of appearing as a new line */}
                            {thinking && <Thinking k={`m${history.length}`} word={thinking.word} leaving={thinking.leaving} />}
                            <div className="chat-tail" aria-hidden="true" />
                        </div>
                    </div>
                    <Veil edge="top" />
                    <Veil edge="bottom" />
                </div>
                {/* what the visitor types: a full-width field at the bottom of the box */}
                <Field text={draft} caret={ready || draft.length > 0} idle={!ready} resetKey={history.length} />
                {/* the real input, invisible, laid over the field: on phones a tap anywhere there opens the keyboard.
                    never disabled (that would close the keyboard after every message). typing is always possible;
                    only sending waits until the narrator has finished */}
                <input ref={inputRef} className="chat-input" value={draft} maxLength={500} autoComplete="off" autoCapitalize="sentences"
                       autoCorrect="on" spellCheck enterKeyHint="send" aria-label="your message"
                       onChange={(e) => setDraft(e.target.value)}
                       onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } }} />
            </div>
            <button className="chat-esc" onClick={close}>esc</button>
            {/* the one line of fine print */}
            <p className="chat-note">his pr department is an ai</p>
        </div>
    );
}
