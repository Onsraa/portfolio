import { Suspense, lazy, useEffect } from 'react';
import { usePath, navigate } from './router';
import LandingPage from '@pages/LandingPage';

// a page's file can be gone: a new version was deployed while this tab was open. then reload once onto the same
// address, to pick up the new version, and wait quietly meanwhile (a flag stops a reload loop if something else is wrong)
function page(load) {
    return lazy(() => load().catch((error) => {
        let first = true;
        try {
            first = !sessionStorage.getItem('reloaded-for-update');
            sessionStorage.setItem('reloaded-for-update', '1');
        } catch { /* storage blocked: reload once anyway */ }
        if (!first) throw error;
        window.location.reload();
        return new Promise(() => {});
    }));
}
// once a page has loaded fine, a later deploy may reload again
window.addEventListener('load', () => setTimeout(() => { try { sessionStorage.removeItem('reloaded-for-update'); } catch { /* fine */ } }, 5000));

// the landing page (and its chat) is in the main bundle; the other pages load when they're opened
const PAGES = {
    '/watching': page(() => import('@pages/WatchingPage')),
    '/admin': page(() => import('@pages/AdminPage')),
};

function Home() {
    return <LandingPage />;
}

function Redirect() {
    useEffect(() => navigate('/', { replace: true }), []);
    return null;
}

export default function App() {
    const path = usePath();
    const Page = path === '/' ? Home : PAGES[path] || Redirect;
    // keyed by path: each page mounts fresh and fades in
    return <div className="page" key={path}><Suspense fallback={null}><Page /></Suspense></div>;
}
