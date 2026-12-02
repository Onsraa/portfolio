import { useSyncExternalStore } from 'react';

// a tiny router for a handful of pages (replaces react-router: ~15 kb less). paths only, no params.
const listeners = new Set();
const notify = () => listeners.forEach((l) => l());
window.addEventListener('popstate', notify);

const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };
const getPath = () => window.location.pathname.replace(/\/+$/, '') || '/';

export const usePath = () => useSyncExternalStore(subscribe, getPath);

// every page change fades the current page out, then the new one in (see .page in index.css)
const OUT_MS = 350;
let leaving = false;
export function navigate(to, { replace = false } = {}) {
    if (to === getPath() || leaving) return;
    const go = () => {
        window.history[replace ? 'replaceState' : 'pushState'](null, '', to);
        document.documentElement.classList.remove('page-leaving');
        leaving = false;
        notify();
    };
    if (replace || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { go(); return; }
    leaving = true;
    document.documentElement.classList.add('page-leaving');
    setTimeout(go, OUT_MS);
}

// an <a> that changes page without reloading; ctrl/cmd/middle clicks still open a new tab
export function Link({ to, onClick, children, ...rest }) {
    const click = (e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        navigate(to);
    };
    return <a href={to} onClick={click} {...rest}>{children}</a>;
}
