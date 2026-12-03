import { useEffect, useRef, useState } from 'react';
import HiddenPage from './HiddenPage';
import Veil from './Veil';
import './AdminPage.css';

const today = () => new Date().toISOString().slice(0, 10);
const empty = () => ({ kind: 'film', title: '', rating: '', reviewed: today(), year: '', poster: null, tmdb_id: null, review: '', seasons: [], watching_now: false, rewatches: 0, moods: [] });
const MOODS = ['slow', 'mind-bending', 'comfort', 'dark', 'funny', 'beautiful', 'tense', 'epic', 'tender', 'strange'];

async function api(path, method = 'GET', body) {
    const r = await fetch(path, {
        method,
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        credentials: 'same-origin',
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || `error ${r.status}`);
    return data;
}

// the admin panel: log in with the admin password, then add, edit and remove films and series
export default function AdminPage() {
    const [admin, setAdmin] = useState(null);   // null while checking
    const [error, setError] = useState('');
    useEffect(() => {
        api('/api/admin/session').then((d) => setAdmin(d.admin)).catch(() => { setAdmin(false); setError('the api is not reachable (run with `vercel dev` locally)'); });
    }, []);

    return (
        <HiddenPage title="admin" className="a-page">
            {admin === null ? null : admin
                ? <Watching onLogout={() => api('/api/admin/session', 'DELETE').then(() => setAdmin(false))} />
                : <Login onIn={() => { setError(''); setAdmin(true); }} error={error} setError={setError} />}
        </HiddenPage>
    );
}

function Login({ onIn, error, setError }) {
    const [password, setPassword] = useState('');
    const submit = (e) => {
        e.preventDefault();
        api('/api/admin/session', 'POST', { password }).then(onIn).catch((err) => setError(err.message));
    };
    return (
        <form className="a-login h-in" onSubmit={submit}>
            <label>password
                <input type="password" value={password} autoFocus autoComplete="current-password" onChange={(e) => setPassword(e.target.value)} />
            </label>
            <button type="submit">enter</button>
            {error && <p className="a-error">{error}</p>}
        </form>
    );
}

// suggestions from tmdb while typing a title: picking one fills the title, year, kind, poster (and the seasons of a series)
function useSuggestions(title, enabled) {
    const [results, setResults] = useState([]);
    useEffect(() => {
        if (!enabled || title.trim().length < 2) { setResults([]); return undefined; }
        const t = setTimeout(() => api(`/api/admin/tmdb?q=${encodeURIComponent(title)}`).then((d) => setResults(d.results || [])).catch(() => setResults([])), 300);
        return () => clearTimeout(t);
    }, [title, enabled]);
    return [results, () => setResults([])];
}

// the whole form, for adding and editing. the first line is enough to add a title; "details" opens the rest
function ItemForm({ value, onChange, onSubmit, submitLabel, onCancel, open: startOpen = false }) {
    const [open, setOpen] = useState(startOpen);
    const [typing, setTyping] = useState(false);
    const [suggestions, clearSuggestions] = useSuggestions(value.title, typing);
    const set = (k) => (e) => onChange({ ...value, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
    const pick = async (r) => {
        setTyping(false);
        clearSuggestions();
        let seasons = value.seasons;
        if (r.kind === 'series') {
            const d = await api(`/api/admin/tmdb?tv=${r.tmdb_id}`).catch(() => ({ seasons: 0 }));
            seasons = Array.from({ length: d.seasons || 0 }, (_, i) => value.seasons[i] || { n: i + 1, rating: '', review: '' });
        }
        onChange({ ...value, title: r.title, year: r.year || '', kind: r.kind, poster: r.poster, tmdb_id: r.tmdb_id, seasons: r.kind === 'series' ? seasons : [] });
    };
    const setSeason = (i, k) => (e) => onChange({ ...value, seasons: value.seasons.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)) });
    const addSeason = () => onChange({ ...value, seasons: [...value.seasons, { n: value.seasons.length + 1, rating: '', review: '' }] });
    const toggleMood = (m) => onChange({ ...value, moods: value.moods.includes(m) ? value.moods.filter((x) => x !== m) : [...value.moods, m] });
    return (
        <form className="a-form" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
            <div className="a-form-line">
                {value.poster ? <img className="a-poster" src={value.poster} alt="" /> : null}
                <div className="a-title-wrap">
                    <input className="a-title" placeholder="title" value={value.title} required aria-label="title" autoComplete="off"
                           onChange={(e) => { setTyping(true); onChange({ ...value, title: e.target.value, poster: null, tmdb_id: null }); }}
                           onBlur={() => setTimeout(() => setTyping(false), 200)} />
                    {suggestions.length > 0 && (
                        <ul className="a-suggest">
                            {suggestions.map((r) => (
                                <li key={r.tmdb_id}>
                                    <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(r)}>
                                        {r.poster ? <img src={r.poster} alt="" /> : <span className="a-noposter" />}
                                        <span>{r.title}</span><span className="a-meta">{r.year || ''} · {r.kind}</span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
                <select value={value.kind} onChange={set('kind')} aria-label="kind">
                    <option value="film">film</option>
                    <option value="series">series</option>
                </select>
                <input type="number" min="0" max="5" step="0.1" placeholder="—/5" value={value.rating ?? ''} onChange={set('rating')} aria-label="rating out of 5" />
            </div>
            <div className="a-form-line">
                <input type="date" value={value.reviewed} onChange={set('reviewed')} aria-label="reviewed on" required />
                <button type="button" className="a-quiet" onClick={() => setOpen(!open)}>{open ? 'fewer details' : 'details'}</button>
                <span className="a-spacer" />
                {onCancel && <button type="button" className="a-quiet" onClick={onCancel}>cancel</button>}
                <button type="submit">{submitLabel}</button>
            </div>
            {open && (
                <div className="a-details">
                    <textarea placeholder="what he thought of it (shown on the page, the narrator may quote it)" maxLength={600} rows={3} value={value.review} onChange={set('review')} aria-label="review" />
                    <div className="a-form-line">
                        <input type="number" min="1880" max="2100" placeholder="year" value={value.year ?? ''} onChange={set('year')} aria-label="year" />
                        <label className="a-check"><input type="checkbox" checked={!!value.watching_now} onChange={set('watching_now')} /> watching now</label>
                        <label className="a-check">rewatched <input type="number" min="0" max="99" value={value.rewatches || 0} onChange={set('rewatches')} aria-label="rewatches" /></label>
                    </div>
                    <div className="a-moods">
                        {MOODS.map((m) => <button type="button" key={m} className={`a-mood${value.moods.includes(m) ? ' on' : ''}`} onClick={() => toggleMood(m)}>{m}</button>)}
                    </div>
                    {value.kind === 'series' && (
                        <div className="a-seasons">
                            {value.seasons.map((x, i) => (
                                <div key={i} className="a-season">
                                    <span className="a-meta">s{x.n}</span>
                                    <input type="number" min="0" max="5" step="0.1" placeholder="—/5" value={x.rating ?? ''} onChange={setSeason(i, 'rating')} aria-label={`season ${x.n} rating`} />
                                    <input className="a-title" placeholder="a word on this season" value={x.review || ''} onChange={setSeason(i, 'review')} aria-label={`season ${x.n} review`} />
                                </div>
                            ))}
                            <button type="button" className="a-quiet" onClick={addSeason}>+ season</button>
                            <p className="a-meta">rate the seasons and the series gets their average, unless you rate it yourself.</p>
                        </div>
                    )}
                </div>
            )}
        </form>
    );
}

function Watching({ onLogout }) {
    const [items, setItems] = useState([]);
    const [draft, setDraft] = useState(empty);
    const [editing, setEditing] = useState(null);   // { id, ...fields }
    const [error, setError] = useState('');
    const load = () => api('/api/admin/watching').then((d) => setItems(d.items)).catch((e) => setError(e.message));
    useEffect(() => { load(); }, []);

    const run = (promise) => promise.then(() => { setError(''); return load(); }).catch((e) => setError(e.message));
    const add = () => run(api('/api/admin/watching', 'POST', draft).then(() => setDraft({ ...empty(), kind: draft.kind })));
    // (posters come from tmdb, which asks to be credited)
    const save = () => run(api('/api/admin/watching', 'PUT', editing).then(() => setEditing(null)));
    const remove = (item) => { if (window.confirm(`remove "${item.title}"?`)) run(api('/api/admin/watching', 'DELETE', { id: item.id })); };

    const sorted = [...items].sort((a, b) => b.reviewed.localeCompare(a.reviewed));
    return (
        <div className="a-board">
            <section className="a-col h-in">
                <h2>films and series</h2>
                <ItemForm value={draft} onChange={setDraft} onSubmit={add} submitLabel="add" />
                {error && <p className="a-error">{error}</p>}
                <Scroll>
            {['film', 'series'].map((kind) => (
                <div key={kind} className="a-group">
                    <h3>{kind === 'film' ? 'films' : 'series'} <span className="a-meta">{items.filter((i) => i.kind === kind).length}</span></h3>
                    <ol className="a-list">
                        {sorted.filter((i) => i.kind === kind).map((item) => (editing?.id === item.id
                            ? <li key={item.id}><ItemForm value={editing} onChange={setEditing} onSubmit={save} submitLabel="save" onCancel={() => setEditing(null)} open /></li>
                            : (
                                <li key={item.id} className="a-row">
                                    <span className="a-name">
                                        {item.poster ? <img className="a-poster" src={item.poster} alt="" /> : <span className="a-noposter" />}
                                        {item.title}{item.year ? <span className="a-meta"> {item.year}</span> : null}
                                        {(item.watching_now || item.rewatches > 0) && (
                                            <span className="a-meta a-facts">{[item.watching_now && 'now', item.rewatches > 0 && `seen ${item.rewatches + 1}×`].filter(Boolean).join(' · ')}</span>
                                        )}
                                    </span>
                                    <span className="a-meta">{item.rating ?? '—'}/5 · {item.reviewed}</span>
                                    <button className="a-quiet" onClick={() => setEditing({ ...empty(), ...item, rating: item.rating ?? '', year: item.year ?? '', seasons: (item.seasons || []).map((x) => ({ ...x, rating: x.rating ?? '' })) })}>edit</button>
                                    <button className="a-quiet" onClick={() => remove(item)}>remove</button>
                                </li>
                            )))}
                    </ol>
                </div>
            ))}
                </Scroll>
            </section>
            <Inbox />
            <Logs />
            <button className="a-quiet a-logout" onClick={onLogout}>log out</button>
        </div>
    );
}

// a column's list: it scrolls inside its column, under the same soft edges as the chat
function Scroll({ children }) {
    return (
        <div className="a-scrollbox">
            <div className="a-scroll">{children}</div>
            <Veil edge="top" />
            <Veil edge="bottom" />
        </div>
    );
}

// picking several items in a list to delete them: a checkbox each, "all", and one delete button
function useSelection(ids) {
    const [picked, setPicked] = useState(() => new Set());
    const all = ids.length > 0 && ids.every((id) => picked.has(id));
    return {
        has: (id) => picked.has(id),
        toggle: (id) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; }),
        toggleAll: () => setPicked(all ? new Set() : new Set(ids)),
        clear: () => setPicked(new Set()),
        all,
        list: ids.filter((id) => picked.has(id)),
    };
}

function SelectionBar({ selection, total, noun, onDelete }) {
    if (!total) return null;
    const n = selection.list.length;
    const remove = () => {
        if (!n) return;
        const what = selection.all ? `all ${total} ${noun}` : `${n} ${noun}`;
        if (window.confirm(`delete ${what}? this can't be undone.`)) onDelete(selection.all ? 'all' : selection.list);
    };
    return (
        <div className="a-select">
            <label className="a-check"><input type="checkbox" checked={selection.all} onChange={selection.toggleAll} /> all</label>
            <button className="a-quiet a-delete" disabled={!n} onClick={remove}>delete{n ? ` (${n})` : ''}</button>
        </div>
    );
}

// messages left through the chat, newest first; "answer" opens your mail app
function Inbox() {
    const [messages, setMessages] = useState(null);
    const load = () => api('/api/admin/inbox').then((d) => setMessages(d.messages)).catch(() => setMessages([]));
    useEffect(() => { load(); }, []);
    const selection = useSelection((messages || []).map((m) => m.t));
    const remove = (ids) => api('/api/admin/inbox', 'DELETE', { ids }).then(() => { selection.clear(); load(); });
    const when = (t) => new Date(t).toISOString().slice(0, 16).replace('T', ' ');
    return (
        <section className="a-col h-in">
            <h2>messages <span className="a-meta">{messages?.length ?? ''}</span></h2>
            <SelectionBar selection={selection} total={messages?.length || 0} noun="messages" onDelete={remove} />
            <Scroll>
            {messages?.length === 0 && <p className="a-meta">none yet</p>}
            <ol className="a-list">
                {messages?.map((m) => (
                    <li key={m.t} className="a-msg">
                        <label className="a-check">
                            <input type="checkbox" checked={selection.has(m.t)} onChange={() => selection.toggle(m.t)} aria-label="select" />
                            <span className="a-meta">{when(m.t)} · {m.email}</span>
                        </label>
                        <p className="a-msg-body">{m.message}</p>
                        <a className="a-answer" href={`mailto:${m.email}?subject=${encodeURIComponent('re: your message')}`}>answer</a>
                    </li>
                ))}
            </ol>
            </Scroll>
        </section>
    );
}

// what visitors said to the narrator (anonymised, last 30 days), newest first; click one to read it
function Logs() {
    const [conversations, setConversations] = useState(null);
    const [open, setOpen] = useState(null);
    const load = () => api('/api/admin/logs').then((d) => setConversations(d.conversations)).catch(() => setConversations([]));
    useEffect(() => { load(); }, []);
    const selection = useSelection((conversations || []).map((c) => c.id));
    const remove = (ids) => api('/api/admin/logs', 'DELETE', { ids }).then(() => { selection.clear(); load(); });
    const when = (t) => new Date(t).toISOString().slice(0, 16).replace('T', ' ');
    return (
        <section className="a-col h-in">
            <h2>conversations <span className="a-meta">{conversations?.length ?? ''}</span></h2>
            <SelectionBar selection={selection} total={conversations?.length || 0} noun="conversations" onDelete={remove} />
            <Scroll>
            {conversations?.length === 0 && <p className="a-meta">none yet</p>}
            <ol className="a-list">
                {conversations?.map((c) => (
                    <li key={c.id} className="a-log">
                        <div className="a-log-row">
                            <input type="checkbox" checked={selection.has(c.id)} onChange={() => selection.toggle(c.id)} aria-label="select" />
                            <button className="a-quiet a-log-head" onClick={() => setOpen(open === c.id ? null : c.id)}>
                                {when(c.turns[0].t)} · {c.turns.length} messages · “{c.turns[0].visitor.slice(0, 48)}”
                            </button>
                        </div>
                        {open === c.id && (
                            <div className="a-log-body">
                                {c.turns.map((t, i) => (
                                    <div key={i} className="a-turn">
                                        <p><span className="a-who">visitor</span>{t.visitor}</p>
                                        <p><span className="a-who">narrator{t.reason ? ` (${t.reason})` : ''}</span>{t.reply.replace(/\{\{[^}]*\}\}/g, '')}</p>
                                    </div>
                                ))}
                            </div>
                        )}
                    </li>
                ))}
            </ol>
            </Scroll>
        </section>
    );
}
