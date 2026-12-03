import { isAdmin } from '../_core/auth.js';

// admin only. GET ?q=title → up to 8 films and series from tmdb: { title, year, kind, poster, tmdb_id }
// GET ?tv=<tmdb id> → { seasons: n } for a series. needs TMDB_TOKEN (tmdb's "api read access token")
const IMG = 'https://image.tmdb.org/t/p/w185';

async function tmdb(path) {
    const r = await fetch(`https://api.themoviedb.org/3/${path}`, {
        headers: { authorization: `Bearer ${process.env.TMDB_TOKEN}`, accept: 'application/json' },
        signal: AbortSignal.timeout(6000),
    });
    if (!r.ok) throw new Error(`tmdb ${r.status}`);
    return r.json();
}

export default async function handler(req, res) {
    if (!isAdmin(req)) return res.status(401).json({ error: 'not logged in' });
    if (!process.env.TMDB_TOKEN) return res.status(200).json({ results: [], configured: false });
    try {
        const { q, tv } = req.query || {};
        if (tv) {
            const d = await tmdb(`tv/${encodeURIComponent(tv)}`);
            return res.status(200).json({ seasons: d.number_of_seasons || 0 });
        }
        const query = String(q || '').trim().slice(0, 80);
        if (query.length < 2) return res.status(200).json({ results: [] });
        const d = await tmdb(`search/multi?include_adult=false&query=${encodeURIComponent(query)}`);
        const results = (d.results || [])
            .filter((x) => x.media_type === 'movie' || x.media_type === 'tv')
            .slice(0, 8)
            .map((x) => ({
                title: (x.title || x.name || '').toLowerCase(),
                year: Number((x.release_date || x.first_air_date || '').slice(0, 4)) || null,
                kind: x.media_type === 'tv' ? 'series' : 'film',
                poster: x.poster_path ? `${IMG}${x.poster_path}` : null,
                tmdb_id: String(x.id),
            }));
        return res.status(200).json({ results, configured: true });
    } catch (e) {
        console.error('tmdb', e.message);
        return res.status(502).json({ error: 'tmdb unavailable' });
    }
}
