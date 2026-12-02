import { passwordOk, setSession, clearSession, isAdmin, configured } from '../_core/auth.js';
import { limited, clientKey } from '../_core/redis.js';

// GET → { admin }   POST { password } → logs in   DELETE → logs out
export default async function handler(req, res) {
    if (req.method === 'GET') return res.status(200).json({ admin: isAdmin(req), configured: configured() });
    if (req.method === 'DELETE') { clearSession(res); return res.status(200).json({ admin: false }); }
    if (req.method !== 'POST') return res.status(405).json({ error: 'method not allowed' });

    // 5 tries per 15 minutes per ip
    if (await limited(`login:${clientKey(req)}`, 5, 900).catch(() => false)) return res.status(429).json({ error: 'too many tries, wait a bit' });
    if (!passwordOk(req.body?.password)) return res.status(401).json({ error: 'wrong password' });
    setSession(res);
    return res.status(200).json({ admin: true });
}
