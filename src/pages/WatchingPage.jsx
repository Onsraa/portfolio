import { useEffect, useState } from 'react';
import HiddenPage, { Locked } from './HiddenPage';
import { isUnlocked } from '../data/hiddenPages';
import Veil from './Veil';
import placeholder from '../data/watching.json';
import './WatchingPage.css';

const latestFirst = (list) => [...list].sort((a, b) => (b.reviewed || '').localeCompare(a.reviewed || ''));

// the list comes from /api/watching (edited in /admin). `npm run dev` has no /api, so it shows the placeholder file
function useWatching() {
    const [data, setData] = useState(null);
    useEffect(() => {
        let alive = true;
        fetch('/api/watching')
            .then((r) => (r.ok ? r.json() : Promise.reject()))
            .then((d) => alive && setData(d))
            .catch(() => alive && setData({ films: placeholder.films, series: placeholder.series }));
        return () => { alive = false; };
    }, []);
    return data;
}
const rating = (r) => (r == null ? '—' : `${r}/5`);
const RATINGS = [['any', null], ['3+', 3], ['4+', 4], ['4.5+', 4.5]];

// a centred box like the chat's, a bit larger: films on the left, series on the right. one filter row above it
// (all / films / series, latest / best, a minimum rating, moods). a title opens to his review and its seasons.
// it scrolls with the same soft edges as the conversation
export default function WatchingPage() {
    if (!isUnlocked('/watching')) return <Locked />;
    return <Watching />;
}

function Filters({ value, onChange, moods, anyNow }) {
    const set = (k, v) => () => onChange({ ...value, [k]: value[k] === v && k === 'mood' ? null : v });
    const opt = (k, v, label) => <button key={label} className={`w-opt${value[k] === v ? ' on' : ''}`} onClick={set(k, v)}>{label}</button>;
    return (
        <div className="w-filters h-in" data-keep-click>
            <span className="w-group">{opt('kind', 'all', 'all')}{opt('kind', 'film', 'films')}{opt('kind', 'series', 'series')}</span>
            <span className="w-group">{opt('sort', 'latest', 'latest')}{opt('sort', 'best', 'best')}</span>
            <span className="w-group">{RATINGS.map(([label, r]) => opt('min', r, label))}</span>
            {(moods.length > 0 || anyNow) && (
                <span className="w-group">{anyNow && opt('mood', 'now', 'now')}{moods.map((m) => opt('mood', m, m))}</span>
            )}
        </div>
    );
}

// lucide's eye, drawn sharp: pointed corners, square ends
const Eye = () => (
    <svg className="w-eye" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true">
        <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
        <circle cx="12" cy="12" r="3" />
    </svg>
);

// a title: its poster, the name and year, and under them a quiet line of facts (rating, times seen, now).
// it opens to his review, set apart as his words, and the seasons
function Row({ item, delay }) {
    const [open, setOpen] = useState(false);
    const seen = item.rewatches > 0 ? item.rewatches + 1 : 0;
    const seasons = (item.seasons || []).filter((x) => x.rating != null || x.review);
    const more = item.review || seasons.length > 0;
    return (
        <li className={`w-item h-in${open ? ' open' : ''}`} style={delay}>
            <button className="w-row" onClick={() => more && setOpen(!open)} aria-expanded={more ? open : undefined} disabled={!more}>
                {item.poster ? <img className="w-poster" src={item.poster} alt="" width="32" height="48" loading="lazy" decoding="async" /> : <span className="w-poster w-poster-none" />}
                <span className="w-text">
                    <span className="w-title">
                        {item.title}
                        {item.year ? <span className="w-year"> {item.year}</span> : null}
                    </span>
                    <span className="w-meta">
                        <span className="w-rating">{rating(item.rating)}</span>
                        {seen ? <span className="w-seen" title={`seen ${seen} times`}><Eye />{seen}</span> : null}
                        {item.watching_now ? <span className="w-now">watching now</span> : null}
                    </span>
                </span>
            </button>
            {open && (
                <div className="w-more">
                    {item.review && <p className="w-review">{item.review}</p>}
                    {seasons.map((x) => (
                        <p key={x.n} className="w-season"><span className="w-season-n">s{x.n}</span> {rating(x.rating)}{x.review ? <span className="w-season-review"> {x.review}</span> : null}</p>
                    ))}
                </div>
            )}
        </li>
    );
}

function Watching() {
    const watching = useWatching();
    const [f, setF] = useState({ kind: 'all', sort: 'latest', min: null, mood: null });
    let n = 0;
    const delay = () => ({ animationDelay: `${0.04 * n++ + 0.1}s` });
    const all = watching ? [...watching.films, ...watching.series] : [];
    const moods = [...new Set(all.flatMap((i) => i.moods || []))].sort();
    const anyNow = all.some((i) => i.watching_now);
    const keep = (i) => (f.min == null || (i.rating ?? -1) >= f.min)
        && (!f.mood || (f.mood === 'now' ? i.watching_now : (i.moods || []).includes(f.mood)));
    const order = (list) => [...list].sort(f.sort === 'best'
        ? (a, b) => (b.rating ?? -1) - (a.rating ?? -1) || (b.reviewed || '').localeCompare(a.reviewed || '')
        : (a, b) => (b.reviewed || '').localeCompare(a.reviewed || ''));
    const columns = watching ? [['films', watching.films], ['series', watching.series]].filter(([name]) => f.kind === 'all' || (f.kind === 'film' ? name === 'films' : name === 'series')) : [];
    return (
        <HiddenPage title="watching" className="w-page" clickAway>
            <div className="w-stage">
                {watching && <Filters value={f} onChange={setF} moods={moods} anyNow={anyNow} />}
                <div className="w-box" data-keep-click>
                    <div className="w-scroll">
                        {watching && <div className={`w-cols${columns.length === 1 ? ' one' : ''}`}>
                            {columns.map(([name, list]) => {
                                const shown = order(list.filter(keep));
                                return (
                                    <section key={name} className="w-col">
                                        <h2 className="h-in" style={delay()}>{name}</h2>
                                        <ol>
                                            {shown.map((item) => <Row key={`${item.title}-${item.reviewed}`} item={item} delay={delay()} />)}
                                            {shown.length === 0 && <li className="w-item w-empty h-in" style={delay()}>{list.length ? 'nothing with these filters' : 'nothing yet'}</li>}
                                        </ol>
                                    </section>
                                );
                            })}
                        </div>}
                        {/* tmdb's terms ask for a credit: it sits at the very end of the list, out of the way */}
                        {all.some((i) => i.poster) && <p className="w-credit">posters from tmdb, which doesn't endorse this.</p>}
                    </div>
                    <Veil edge="top" />
                    <Veil edge="bottom" />
                </div>
            </div>
        </HiddenPage>
    );
}
