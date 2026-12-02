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
