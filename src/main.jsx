import { createRoot } from 'react-dom/client';
// fonts are self-hosted: ibm plex mono (latin, regular: the only weight used); special elite is in index.css
import '@fontsource/ibm-plex-mono/latin-400.css';
import App from './App';

// a new version was deployed while this tab was open: the page it asks for no longer exists. reload once, onto the
// same address, to pick up the new version (a flag stops it from reloading in a loop if something else is wrong)
window.addEventListener('vite:preloadError', (event) => {
    try {
        if (sessionStorage.getItem('reloaded-for-update')) return;
        sessionStorage.setItem('reloaded-for-update', '1');
    } catch { /* storage blocked: reload anyway, at most this once per load */ }
    event.preventDefault();
    window.location.reload();
});
window.addEventListener('load', () => setTimeout(() => { try { sessionStorage.removeItem('reloaded-for-update'); } catch { /* fine */ } }, 10000));
import './index.css';

createRoot(document.getElementById('root')).render(<App />);
