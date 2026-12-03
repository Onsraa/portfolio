import { redis, hasRedis } from './redis.js';

// the films and series list, stored as one json value. an item:
//   { id, kind: 'film'|'series', title, year, poster, tmdb_id, rating, reviewed, review,
//     seasons: [{ n, rating, review }] (series), watching_now, rewatches, moods: [..] }
const KEY = 'watching';

export async function readWatching() {
    if (!hasRedis) return [];
    const raw = await redis('GET', KEY);
    return raw ? JSON.parse(raw) : [];
}

export async function writeWatching(items) {
    await redis('SET', KEY, JSON.stringify(items));
}

// what the public page gets: everything but the internal ids
export const publicItem = ({ title, year, poster, rating, reviewed, review, seasons, watching_now, rewatches, moods }) =>
    ({ title, year: year ?? null, poster: poster ?? null, rating, reviewed, review: review || '', seasons: seasons || [], watching_now: !!watching_now, rewatches: rewatches || 0, moods: moods || [] });

// newest review first, split by kind
export function grouped(items) {
    const sorted = [...items].sort((a, b) => (b.reviewed || '').localeCompare(a.reviewed || ''));
    const clean = publicItem;
    return {
        films: sorted.filter((i) => i.kind === 'film').map(clean),
        series: sorted.filter((i) => i.kind === 'series').map(clean),
    };
}

// a rating: empty, or 0 to 5 with at most one decimal (4.8, not 4.85)
function readRating(value, label = 'rating') {
    if (value === null || value === '' || value === undefined) return null;
    const r = Number(value);
    if (!(r >= 0 && r <= 5 && Math.abs(Math.round(r * 10) - r * 10) < 1e-9)) throw new Error(`${label} must be 0 to 5, with at most one decimal`);
    return r;
}
export const MOODS = ['slow', 'mind-bending', 'comfort', 'dark', 'funny', 'beautiful', 'tense', 'epic', 'tender', 'strange'];

// checks and normalises an item coming from the admin panel; throws a message on bad input
export function validItem(input) {
    const kind = input.kind === 'series' ? 'series' : input.kind === 'film' ? 'film' : null;
    const title = String(input.title || '').trim().slice(0, 120);
    const reviewed = String(input.reviewed || '').slice(0, 10);
    if (!kind) throw new Error('kind must be film or series');
    if (!title) throw new Error('title is required');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(reviewed)) throw new Error('reviewed must be a date (yyyy-mm-dd)');
    const year = input.year ? Number(input.year) : null;
    if (year !== null && !(year >= 1880 && year <= 2100)) throw new Error('year looks wrong');
    const poster = input.poster && /^https:\/\/image\.tmdb\.org\/t\/p\/\w+\/[\w.-]+$/.test(input.poster) ? input.poster : null;
    const seasons = kind === 'series' && Array.isArray(input.seasons)
        ? input.seasons.slice(0, 40).map((x, i) => ({ n: Number(x.n) || i + 1, rating: readRating(x.rating, `season ${x.n || i + 1} rating`), review: String(x.review || '').trim().slice(0, 400) }))
        : [];
    // a series with rated seasons and no overall rating gets their average
    let rating = readRating(input.rating);
    const rated = seasons.filter((x) => x.rating !== null);
    if (rating === null && rated.length) rating = Math.round((rated.reduce((a, x) => a + x.rating, 0) / rated.length) * 10) / 10;
    return {
        kind, title, reviewed, rating, year, poster,
        tmdb_id: input.tmdb_id ? String(input.tmdb_id).slice(0, 20) : null,
        review: String(input.review || '').trim().slice(0, 600),
        seasons,
        watching_now: !!input.watching_now,
        rewatches: Math.max(0, Math.min(99, Math.round(Number(input.rewatches) || 0))),
        moods: (Array.isArray(input.moods) ? input.moods : []).map((m) => String(m).trim().toLowerCase().slice(0, 20)).filter(Boolean).slice(0, 6),
    };
}

// the narrator's search over the whole list (see find_watching in model.js). scales to thousands of items:
// one pass over the list in memory, at most 5 results back.
const fold = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

export const FIND_WATCHING = {
    type: 'function',
    function: {
        name: 'find_watching',
        description: 'search the films and series teddy rated. returns at most 5 matches and how many matched in total.',
        parameters: {
            type: 'object',
            properties: {
                query: { type: 'string', description: 'words from a title, e.g. "severance". leave empty to browse.' },
                kind: { type: 'string', enum: ['film', 'series', 'any'], description: 'film, series, or any (default).' },
                min_rating: { type: 'number', description: 'only titles rated at least this (0 to 5).' },
                mood: { type: 'string', description: 'only titles with this mood, e.g. slow, mind-bending, comfort, dark, funny, beautiful, tense, epic.' },
                watching_now: { type: 'boolean', description: 'true: only what he is watching these days.' },
                sort: { type: 'string', enum: ['best', 'latest'], description: 'best: highest rated first. latest: most recently reviewed first (default).' },
                limit: { type: 'integer', description: 'how many to return, 1 to 5 (default 5).' },
            },
            additionalProperties: false,
        },
    },
};

// items: [{ kind, title, rating, reviewed }]
export function findWatching(items, { query = '', kind = 'any', min_rating, mood, watching_now, sort = 'latest', limit = 5 } = {}) {
    const words = fold(query).split(' ').filter(Boolean);
    const matches = items.filter((i) => {
        if (kind === 'film' || kind === 'series') { if (i.kind !== kind) return false; }
        if (typeof min_rating === 'number' && !(i.rating >= min_rating)) return false;
        if (mood && !(i.moods || []).includes(fold(mood).replace(/ /g, '-')) && !(i.moods || []).includes(String(mood).toLowerCase())) return false;
        if (watching_now === true && !i.watching_now) return false;
        if (!words.length) return true;
        const title = fold(i.title);
        return words.every((w) => title.includes(w));
    });
    const by = sort === 'best'
        ? (a, b) => (b.rating ?? -1) - (a.rating ?? -1) || (b.reviewed || '').localeCompare(a.reviewed || '')
        : (a, b) => (b.reviewed || '').localeCompare(a.reviewed || '');
    const n = Math.min(5, Math.max(1, Math.round(Number(limit) || 5)));
    return {
        total_matching: matches.length,
        items: [...matches].sort(by).slice(0, n).map((i) => ({
            kind: i.kind, title: i.title, year: i.year ?? null, rating: i.rating, reviewed: i.reviewed,
            review: (i.review || '').slice(0, 240),   // his words: the narrator may quote a few
            seasons: (i.seasons || []).map((x) => ({ n: x.n, rating: x.rating })),
            watching_now: !!i.watching_now, rewatches: i.rewatches || 0, moods: i.moods || [],
        })),
    };
}

// totals for the narrator's instructions
export const counts = (items) => ({ films: items.filter((i) => i.kind === 'film').length, series: items.filter((i) => i.kind === 'series').length });
