import { readWatching, grouped } from '../_core/watching.js';

// /watching for search engines and ai crawlers: the app's own index.html, with the page's title, description,
// canonical url, structured data (schema.org) and the list itself as plain html. the app removes that plain html
// when it starts, and draws the same list. vercel.json rewrites /watching here.
const SITE = 'https://teddytruong.dev';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function entry(item, type) {
    const work = { '@type': type, name: item.title };
    if (item.year) work.datePublished = String(item.year);
    if (item.poster) work.image = item.poster;
    if (item.rating == null) return work;
    return {
        '@type': 'Review',
        itemReviewed: work,
        author: { '@type': 'Person', name: 'Teddy Truong', url: SITE },
        reviewRating: { '@type': 'Rating', ratingValue: item.rating, bestRating: 5, worstRating: 0 },
        ...(item.reviewed ? { datePublished: item.reviewed } : {}),
        ...(item.review ? { reviewBody: item.review } : {}),
    };
}

const line = (i) => `<li>${esc(i.title)}${i.year ? ` (${i.year})` : ''}${i.rating != null ? `, ${i.rating}/5` : ''}${i.review ? `: ${esc(i.review)}` : ''}</li>`;

export default async function handler(req, res) {
    try {
        const [shell, list] = await Promise.all([
            fetch(`https://${req.headers.host}/index.html`).then((r) => r.text()),
            readWatching().then(grouped).catch(() => ({ films: [], series: [] })),
        ]);
        const description = `The films and series Teddy Truong watches, with his ratings out of 5: ${list.films.length} films and ${list.series.length} series.`;
        const ld = {
            '@context': 'https://schema.org',
            '@type': 'ItemList',
            name: 'watching · teddy truong',
            url: `${SITE}/watching`,
            itemListElement: [...list.films.map((i) => entry(i, 'Movie')), ...list.series.map((i) => entry(i, 'TVSeries'))]
                .map((item, n) => ({ '@type': 'ListItem', position: n + 1, item })),
        };
        const body = `<div id="seo"><h1>watching · teddy truong</h1><p>${esc(description)}</p>`
            + `<h2>films</h2><ol>${list.films.map(line).join('')}</ol><h2>series</h2><ol>${list.series.map(line).join('')}</ol>`
            + `<p><a href="/">teddy truong</a></p></div>`;
        const html = shell
            .replace(/<title>[^<]*<\/title>/, '<title>watching · teddy truong</title>')
            .replace(/<meta name="description" content="[^"]*"/, `<meta name="description" content="${esc(description)}"`)
            .replace(/<meta property="og:title" content="[^"]*"/, '<meta property="og:title" content="watching · teddy truong"')
            .replace(/<meta property="og:url" content="[^"]*"/, `<meta property="og:url" content="${SITE}/watching"`)
            .replace(/<link rel="canonical"[^>]*>/, '')
            .replace('</head>', `<link rel="canonical" href="${SITE}/watching" />\n<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>\n</head>`)
            .replace(/<div id="seo">[\s\S]*?<\/div>\s*<!-- \/seo -->/, '')
            .replace('<div id="root"></div>', `<div id="root"></div>\n${body}`);
        res.setHeader('content-type', 'text/html; charset=utf-8');
        res.setHeader('cache-control', 's-maxage=300, stale-while-revalidate=86400');
        return res.status(200).send(html);
    } catch (e) {
        console.error('seo watching', e.message);
        // never a broken page: the plain app still works
        const shell = await fetch(`https://${req.headers.host}/index.html`).then((r) => r.text()).catch(() => '');
        res.setHeader('content-type', 'text/html; charset=utf-8');
        return res.status(200).send(shell || '<!doctype html><title>teddy truong</title><a href="/">teddy truong</a>');
    }
}
