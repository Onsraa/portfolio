import { isAdmin } from '../_core/auth.js';
import { readInbox, deleteInbox } from '../_core/mail.js';

// admin only. GET → the messages left through the chat, newest first. DELETE { ids: [t…] | 'all' } → removes them
export default async function handler(req, res) {
    if (!isAdmin(req)) return res.status(401).json({ error: 'not logged in' });
    try {
        if (req.method === 'DELETE') { await deleteInbox(req.body?.ids); return res.status(200).json({ ok: true }); }
        if (req.method !== 'GET') return res.status(405).json({ error: 'method not allowed' });
        return res.status(200).json({ messages: await readInbox() });
    } catch (e) {
        console.error('inbox', e.message);
        return res.status(502).json({ error: 'storage unavailable' });
    }
}
