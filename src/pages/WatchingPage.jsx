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

// a centred box like the chat's, a bit larger: films on the left, series on the right, newest review first.
// it scrolls with the same soft edges as the conversation
export default function WatchingPage() {
    if (!isUnlocked('/watching')) return <Locked />;
    return <Watching />;
}

function Watching() {
    const watching = useWatching();
    let n = 0;
    const delay = () => ({ animationDelay: `${0.06 * n++ + 0.1}s` });
    return (
        <HiddenPage title="watching" className="w-page" clickAway>
            <div className="w-stage">
                <div className="w-box">
                    <div className="w-scroll">
                        {watching && <div className="w-cols">
                            {[['films', watching.films], ['series', watching.series]].map(([name, list]) => (
                                <section key={name} className="w-col">
                                    <h2 className="h-in" style={delay()}>{name}</h2>
                                    <ol>
                                        {latestFirst(list).map((item, i) => (
                                            <li key={i} className="w-row h-in" style={delay()}>
                                                <span className="w-title">{item.title}</span>
                                                <span className="w-dots" aria-hidden="true" />
                                                <span className="w-rating">{rating(item.rating)}</span>
                                            </li>
                                        ))}
                                        {list.length === 0 && <li className="w-row w-empty h-in" style={delay()}>nothing yet</li>}
                                    </ol>
                                </section>
                            ))}
                        </div>}
                    </div>
                    <Veil edge="top" />
                    <Veil edge="bottom" />
                </div>
            </div>
        </HiddenPage>
    );
}
