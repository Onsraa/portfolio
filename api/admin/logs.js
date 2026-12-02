import { isAdmin } from '../_core/auth.js';
import { readLogs } from '../_core/logs.js';

// admin only. GET → the latest 50 conversations (anonymised, last 30 days)
export default async function handler(req, res) {
    if (!isAdmin(req)) return res.status(401).json({ error: 'not logged in' });
    if (req.method !== 'GET') return res.status(405).json({ error: 'method not allowed' });
    try {
        return res.status(200).json({ conversations: await readLogs() });
    } catch (e) {
        console.error('logs', e.message);
        return res.status(502).json({ error: 'storage unavailable' });
    }
}
