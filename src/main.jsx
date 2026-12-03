import { createRoot } from 'react-dom/client';
// fonts are self-hosted: ibm plex mono (latin, regular: the only weight used); special elite is in index.css
import '@fontsource/ibm-plex-mono/latin-400.css';
import App from './App';
import './index.css';

// the plain text in #seo is for search engines and ai crawlers that don't run javascript; the app replaces it
document.getElementById('seo')?.remove();
createRoot(document.getElementById('root')).render(<App />);
