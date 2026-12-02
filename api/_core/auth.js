import { createHmac, timingSafeEqual } from 'node:crypto';

// admin auth: one password (ADMIN_PASSWORD), then a signed cookie (signed with ADMIN_SECRET, any long random string)
const COOKIE = 'admin';
const DAYS = 7;

const sign = (value) => createHmac('sha256', process.env.ADMIN_SECRET || '').update(value).digest('base64url');

function same(a, b) {
    const x = Buffer.from(String(a)), y = Buffer.from(String(b));
    return x.length === y.length && timingSafeEqual(x, y);
}

export const configured = () => Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_SECRET && process.env.ADMIN_SECRET.length >= 32);

export const passwordOk = (password) => configured() && same(password, process.env.ADMIN_PASSWORD);

export function setSession(res) {
    const expires = Date.now() + DAYS * 86400 * 1000;
    const value = `${expires}.${sign(String(expires))}`;
    res.setHeader('set-cookie', `${COOKIE}=${value}; Path=/api/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=${DAYS * 86400}`);
}

export function clearSession(res) {
    res.setHeader('set-cookie', `${COOKIE}=; Path=/api/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=0`);
}

export function isAdmin(req) {
    if (!configured()) return false;
    const cookie = String(req.headers.cookie || '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`));
    if (!cookie) return false;
    const [expires, signature] = cookie.slice(COOKIE.length + 1).split('.');
    return Number(expires) > Date.now() && same(signature, sign(expires));
}
