import { useCallback, useEffect, useRef, useState } from 'react';
import data from '../data/portfolioData.json';
import Chat from './Chat';
import { memory } from '../data/chatMemory';
import './LandingPage.css';

const { config } = data;
const SLEEP_MS = 30000;
const MOBILE_MAX = 640;
const CHAT_SWAP_MS = 400;   // the landing's fade out before the chat appears (see .landing.away)

const PANELS = {
    gametag: { alt: true, lines: ['i do it for the lore', '2 times hackathon winner', 'best paper awarded', 'top 10 aimlabs', 'unbeatable in valorant', 'v8 climber'] },
    entity: { lines: ['the new way to experience fashion'] },
    job: { lines: ['plasticity society', 'dressyou', 'essec', 'sncf réseau', 'numérique gagnant'] },
};

export default function LandingPage() {
    const [view, setView] = useState(null);       // which panel is showing
    const [hold, setHold] = useState(null);       // which word stays while the rest blurs out
    const [leaving, setLeaving] = useState(false);
    const [closing, setClosing] = useState(false);
    const [asleep, setAsleep] = useState(false);
    const [chat, setChat] = useState(memory.open);   // back from a hidden page: the chat is still open
    // the landing is hidden while the chat is up. one thing at a time: opening, the landing fades out and then the chat
    // comes in; closing, the chat fades out and then the landing comes back
    const [away, setAway] = useState(memory.open);
    const openChat = () => {
        if (leaving || away) return;
        setAway(true);
        later(() => setChat(true), CHAT_SWAP_MS);
    };
    const closeChat = () => { setChat(false); setAway(false); };
    const [dy, setDy] = useState(0);
    const [pos, setPos] = useState(null);
    const lineRef = useRef(null);
    const sleepTimer = useRef(null);
    const timers = useRef([]);

    const arm = useCallback(() => {
        clearTimeout(sleepTimer.current);
        sleepTimer.current = setTimeout(() => setAsleep(true), SLEEP_MS);
    }, []);

    useEffect(() => {
        arm();
        // any sign of life wakes the page and restarts the clock: mouse, touch, scroll, typing, clicks
        const events = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'];
        const onActivity = () => { setAsleep(false); arm(); };
        events.forEach((e) => window.addEventListener(e, onActivity, { passive: true, capture: true }));
        const pending = timers.current;
        return () => { events.forEach((e) => window.removeEventListener(e, onActivity, { capture: true })); clearTimeout(sleepTimer.current); pending.forEach(clearTimeout); };
    }, [arm]);

    const later = (fn, ms) => timers.current.push(setTimeout(fn, ms));

    const reset = () => { setView(null); setLeaving(false); setClosing(false); setHold(null); setDy(0); setPos(null); };

    const toggle = (name) => (e) => {
        if (view) {
            if (closing || view !== name) return;
            setClosing(true);
            later(reset, 350);
            return;
        }
        if (leaving) return;
        const mobile = window.innerWidth <= MOBILE_MAX;
        let shift = 0;
        if (mobile) {
            // the opened word slides up to the top margin. the page stops scrolling while a word is open (it jumps back
            // to the top), so the distance is counted from the top of the page, not from where it's scrolled to
            const sec = e.currentTarget.closest('section');
            shift = Math.round(48 - (sec.getBoundingClientRect().top + window.scrollY));
            setPos({ x: Math.round(window.innerWidth / 2), y: Math.round(window.innerHeight / 2) });
        } else if (lineRef.current) {
            // the panel opens where the "i'm early" line sits
            const r = lineRef.current.getBoundingClientRect();
            setPos({ x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) });
        }
        setDy(shift);
        setHold(name);
        setLeaving(true);
        later(() => setView(name), 450);
    };

    // esc closes an open word (gametag, entity, job), like clicking it again. when the chat is open, the chat handles esc
    useEffect(() => {
        if (!view || chat) return undefined;
        const onKey = (e) => { if (e.key === 'Escape') toggle(view)(e); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    });

    const slide = (name) => ({ transform: hold === name && dy ? `translateY(${dy}px)` : 'translateY(0)' });
    const panel = view && PANELS[view];

    return (
        <div className={`landing${hold || chat ? ' held' : ''}${asleep ? ' asleep' : ''}${away ? ' away' : ''}`}
            
             onClick={(e) => { if (view && !e.target.closest('.l-btn')) toggle(view)(e); }}>   {/* a click anywhere closes an open word */}
            <h1 className="l-sr">Teddy Truong</h1>
            <p className="l-sr">{config.description}</p>
            <main className={`landing-page${leaving ? ` out${hold ? ` hold-${hold}` : ''}` : ''}`}>
                {/* the lamb is the narrator's face: tapping it opens the chat (so does the line in the middle) */}
                <button className="l-logo fx d3" onClick={openChat} aria-label="talk to the narrator">
                    <img src="/lamb.webp" width="108" height="120" alt="" />
                </button>
                <section className="l-tl" style={slide('gametag')}>
                    <h2 className="fx d4 keep-g"><button className="l-btn" onClick={toggle('gametag')}>gametag</button></h2>
                    <p className="fx d3 keep-g">teddy truong</p>
                </section>
                <section className="l-tr" style={slide('entity')}>
                    <h2 className="fx d3 keep-e"><button className="l-btn" onClick={toggle('entity')}>entity</button></h2>
                    <p className="fx d2 keep-e"><a href="https://dressyouapp.com" target="_blank" rel="noopener noreferrer">dressyou</a></p>
                </section>

                <p ref={lineRef} className="l-line fx d4">
                    <button className="l-chat-open" onClick={openChat} aria-label="open the chat">
                        <span>i'm not lost,</span><span>i'm early.</span>
                    </button>
                </p>

                <div className="l-bl">
                    <section style={slide('job')}>
                        <h2 className="fx d2 keep-j"><button className="l-btn" onClick={toggle('job')}>job</button></h2>
                        <p className="fx d4 keep-j">dreamer</p>
                    </section>
                </div>


                <div className="l-foot">
                    <div className="l-veil fx d1" aria-hidden="true">
                        {[1, 2, 3, 4].map((n) => <div key={n} className={`v${n}`} />)}
                    </div>
                    <figure className="l-fig fx d2">
                        <figcaption>fig. 1 — the early ones.</figcaption>
                        <img src="/lambs.webp" width="760" height="380" alt="Three lambs leaping, in halftone" />
                    </figure>
                </div>
            </main>

            {chat && <Chat onClose={closeChat} />}

            {panel && (
                <div className={`l-panel${panel.alt ? ' alt' : ''}${closing ? ' closing' : ''}`}
                     style={{ left: pos ? pos.x : '50%', top: pos ? pos.y : '50%' }}>
                    {panel.lines.map((text, i) => <span key={text} className={`ln l${i + 1}`}>{text}</span>)}
                </div>
            )}
            {/* entity: the lamb in its scarf, in the corner opposite the title */}
            {view === 'entity' && (
                <img className={`l-corner${closing ? ' closing' : ''}`} src="/lamb-scarf.webp" width="156" height="240" alt="" aria-hidden="true" />
            )}
        </div>
    );
}
