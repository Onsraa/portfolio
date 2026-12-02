import { readWatching, grouped } from './_core/watching.js';

// GET → { films, series }, newest review first. public; cached briefly at the edge
export default async function handler(req, res) {
    if (req.method !== 'GET') return res.status(405).json({ error: 'method not allowed' });
    try {
        res.setHeader('cache-control', 's-maxage=60, stale-while-revalidate=600');
        return res.status(200).json(grouped(await readWatching()));
    } catch (e) {
        console.error('watching', e.message);
        return res.status(502).json({ error: 'unavailable' });
    }
}
