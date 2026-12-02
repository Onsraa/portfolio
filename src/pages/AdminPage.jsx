import { useEffect, useState } from 'react';
import HiddenPage from './HiddenPage';
import Veil from './Veil';
import './AdminPage.css';

const today = () => new Date().toISOString().slice(0, 10);
const empty = () => ({ kind: 'film', title: '', rating: '', reviewed: today() });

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

function ItemForm({ value, onChange, onSubmit, submitLabel, onCancel }) {
    const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
    return (
        <form className="a-form" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
            <select value={value.kind} onChange={set('kind')} aria-label="kind">
                <option value="film">film</option>
                <option value="series">series</option>
            </select>
            <input className="a-title" placeholder="title" value={value.title} onChange={set('title')} aria-label="title" required />
            <input type="number" min="0" max="5" step="0.1" placeholder="—/5" value={value.rating ?? ''} onChange={set('rating')} aria-label="rating out of 5" />
            <input type="date" value={value.reviewed} onChange={set('reviewed')} aria-label="reviewed on" required />
            <button type="submit">{submitLabel}</button>
            {onCancel && <button type="button" className="a-quiet" onClick={onCancel}>cancel</button>}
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
                            ? <li key={item.id}><ItemForm value={editing} onChange={setEditing} onSubmit={save} submitLabel="save" onCancel={() => setEditing(null)} /></li>
                            : (
                                <li key={item.id} className="a-row">
                                    <span className="a-name">{item.title}</span>
                                    <span className="a-meta">{item.rating ?? '—'}/5 · {item.reviewed}</span>
                                    <button className="a-quiet" onClick={() => setEditing({ ...item, rating: item.rating ?? '' })}>edit</button>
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
