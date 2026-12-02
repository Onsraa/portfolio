import { isAdmin } from '../_core/auth.js';
import { readInbox } from '../_core/mail.js';

// admin only. GET → the messages left through the chat, newest first
export default async function handler(req, res) {
    if (!isAdmin(req)) return res.status(401).json({ error: 'not logged in' });
    if (req.method !== 'GET') return res.status(405).json({ error: 'method not allowed' });
    try {
        return res.status(200).json({ messages: await readInbox() });
    } catch (e) {
        console.error('inbox', e.message);
        return res.status(502).json({ error: 'storage unavailable' });
    }
}
