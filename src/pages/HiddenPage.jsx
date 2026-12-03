import { useEffect } from 'react';
import { Link, navigate } from '../router';
import './HiddenPage.css';

// the shell every hidden page shares: same paper and type as the landing, a title, a way back.
// hidden pages are only reachable from links the chat gives out, and are kept out of search results
// clickAway: a click anywhere on the page goes back, like esc (except inside elements marked data-keep-click)
export default function HiddenPage({ title, className = '', clickAway = false, children }) {
    useEffect(() => {
        const meta = document.createElement('meta');
        meta.name = 'robots';
        meta.content = 'noindex, nofollow';
        document.head.appendChild(meta);
        const previous = document.title;
        document.title = `${title} · teddy truong`;
        window.scrollTo(0, 0);
        return () => { meta.remove(); document.title = previous; };
    }, [title]);

    // esc does what "back" does (back to the chat, as it was left), except while typing in a form field
    useEffect(() => {
        const onKey = (e) => {
            if (e.key !== 'Escape' || e.target.closest?.('input, select, textarea')) return;
            navigate('/');
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    return (
        <main className={`hidden-page ${className}`}
              onClick={clickAway ? (e) => { if (!e.target.closest('[data-keep-click]')) navigate('/'); } : undefined}>
            <header className="h-head">
                <h1>{title}</h1>
                <Link className="h-back" to="/">back</Link>
            </header>
            {children}
        </main>
    );
}

// a hidden page opened without passing through the chat
export function Locked() {
    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') navigate('/'); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);
    return (
        <main className="hidden-page h-locked" onClick={() => navigate('/')}>
            <p className="h-in">find the key.</p>
        </main>
    );
}
