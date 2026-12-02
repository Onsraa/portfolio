import { redis, hasRedis } from './redis.js';

// the films and series list, stored as one json value: [{ id, kind: 'film'|'series', title, rating, reviewed }]
const KEY = 'watching';

export async function readWatching() {
    if (!hasRedis) return [];
    const raw = await redis('GET', KEY);
    return raw ? JSON.parse(raw) : [];
}

export async function writeWatching(items) {
    await redis('SET', KEY, JSON.stringify(items));
}

// newest review first, split by kind
export function grouped(items) {
    const sorted = [...items].sort((a, b) => (b.reviewed || '').localeCompare(a.reviewed || ''));
    const clean = ({ title, rating, reviewed }) => ({ title, rating, reviewed });
    return {
        films: sorted.filter((i) => i.kind === 'film').map(clean),
        series: sorted.filter((i) => i.kind === 'series').map(clean),
    };
}

// checks and normalises an item coming from the admin panel; throws a message on bad input
export function validItem(input) {
    const kind = input.kind === 'series' ? 'series' : input.kind === 'film' ? 'film' : null;
    const title = String(input.title || '').trim().slice(0, 120);
    const rating = input.rating === null || input.rating === '' || input.rating === undefined ? null : Number(input.rating);
    const reviewed = String(input.reviewed || '').slice(0, 10);
    if (!kind) throw new Error('kind must be film or series');
    if (!title) throw new Error('title is required');
    // one decimal at most (4.8, not 4.85); rounding to tenths absorbs float noise like 4.8000000001
    if (rating !== null && !(rating >= 0 && rating <= 5 && Math.abs(Math.round(rating * 10) - rating * 10) < 1e-9)) throw new Error('rating must be 0 to 5, with at most one decimal');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(reviewed)) throw new Error('reviewed must be a date (yyyy-mm-dd)');
    return { kind, title, rating, reviewed };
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
                sort: { type: 'string', enum: ['best', 'latest'], description: 'best: highest rated first. latest: most recently reviewed first (default).' },
                limit: { type: 'integer', description: 'how many to return, 1 to 5 (default 5).' },
            },
            additionalProperties: false,
        },
    },
};

// items: [{ kind, title, rating, reviewed }]
export function findWatching(items, { query = '', kind = 'any', min_rating, sort = 'latest', limit = 5 } = {}) {
    const words = fold(query).split(' ').filter(Boolean);
    const matches = items.filter((i) => {
        if (kind === 'film' || kind === 'series') { if (i.kind !== kind) return false; }
        if (typeof min_rating === 'number' && !(i.rating >= min_rating)) return false;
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
        items: [...matches].sort(by).slice(0, n).map(({ kind: k, title, rating, reviewed }) => ({ kind: k, title, rating, reviewed })),
    };
}

// totals for the narrator's instructions
export const counts = (items) => ({ films: items.filter((i) => i.kind === 'film').length, series: items.filter((i) => i.kind === 'series').length });
