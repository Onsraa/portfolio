import { Suspense, lazy, useEffect } from 'react';
import { usePath, navigate } from './router';
import LandingPage from '@pages/LandingPage';

// the landing page (and its chat) is in the main bundle; the other pages load when they're opened
const PAGES = {
    '/watching': lazy(() => import('@pages/WatchingPage')),
    '/admin': lazy(() => import('@pages/AdminPage')),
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
