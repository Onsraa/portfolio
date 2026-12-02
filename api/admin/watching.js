import { randomUUID } from 'node:crypto';
import { isAdmin } from '../_core/auth.js';
import { readWatching, writeWatching, validItem } from '../_core/watching.js';

// admin only. GET → all items (with ids)   POST item → add   PUT { id, ...item } → update   DELETE { id } → remove
export default async function handler(req, res) {
    if (!isAdmin(req)) return res.status(401).json({ error: 'not logged in' });
    try {
        const items = await readWatching();
        if (req.method === 'GET') return res.status(200).json({ items });

        if (req.method === 'POST') {
            const item = { id: randomUUID(), ...validItem(req.body || {}) };
            await writeWatching([...items, item]);
            return res.status(201).json({ item });
        }
        if (req.method === 'PUT') {
            const { id } = req.body || {};
            if (!items.some((i) => i.id === id)) return res.status(404).json({ error: 'not found' });
            const item = { id, ...validItem(req.body) };
            await writeWatching(items.map((i) => (i.id === id ? item : i)));
            return res.status(200).json({ item });
        }
        if (req.method === 'DELETE') {
            const { id } = req.body || {};
            await writeWatching(items.filter((i) => i.id !== id));
            return res.status(200).json({ ok: true });
        }
        return res.status(405).json({ error: 'method not allowed' });
    } catch (e) {
        const status = /must be|required/.test(e.message) ? 400 : 502;
        if (status === 502) console.error('admin watching', e.message);
        return res.status(status).json({ error: status === 400 ? e.message : 'storage unavailable' });
    }
}
