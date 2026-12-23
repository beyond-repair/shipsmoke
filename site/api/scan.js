// ShipSmoke scan API. Server-side crawl of a public site: broken links/assets, dead buttons, forms, SEO and header basics.
// Paid deep scans are unlocked ONLY after the Stripe Checkout Session is verified server-side with the Stripe API.
const dns = require('dns').promises;
const net = require('net');

const FREE_PAGES = 10, PAID_PAGES = 150, MAX_LINK_CHECKS_FREE = 60, MAX_LINK_CHECKS_PAID = 400;
const UA = 'ShipSmokeBot/1.0 (+https://adl-shipsmoke.vercel.app/bot.html)';

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const p = ip.split('.').map(Number);
    return p[0] === 10 || p[0] === 127 || p[0] === 0 || (p[0] === 169 && p[1] === 254) ||
      (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) ||
      (p[0] === 100 && p[1] >= 64 && p[1] <= 127) || p[0] >= 224;
  }
  const l = ip.toLowerCase();
  return l === '::1' || l === '::' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80') || l.startsWith('::ffff:');
}
async function safeHost(hostname) {
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) return false;
  if (net.isIP(hostname)) return !isPrivateIp(hostname);
  try { const addrs = await dns.lookup(hostname, { all: true }); return addrs.length > 0 && addrs.every(a => !isPrivateIp(a.address)); }
  catch { return false; }
}
async function timedFetch(url, opts = {}, ms = 8000) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms); const t0 = Date.now();
  try {
    const u = new URL(url);
    if (!['http:', 'https:'].includes(u.protocol) || !(await safeHost(u.hostname))) return { status: 0, error: 'blocked', ms: 0 };
    let cur = url, r;
    for (let hop = 0; hop < 6; hop++) {
      const cu = new URL(cur);
      if (!['http:', 'https:'].includes(cu.protocol) || !(await safeHost(cu.hostname))) return { status: 0, error: 'blocked', ms: 0 };
      r = await fetch(cur, { redirect: 'manual', signal: ac.signal, headers: { 'user-agent': UA, accept: '*/*' }, ...opts });
      const loc = r.headers.get('location');
      if (r.status >= 300 && r.status < 400 && loc) { cur = new URL(loc, cur).href; continue; }
      break;
    }
    return { r, status: r.status, ms: Date.now() - t0, finalUrl: cur };
  } catch (e) { return { status: 0, error: (e && e.name === 'AbortError') ? 'timeout' : 'network error', ms: Date.now() - t0 }; }
  finally { clearTimeout(t); }
}
function attrs(tag) { const o = {}; tag.replace(/([a-zA-Z:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g, (_, k, __, a, b, c) => { o[k.toLowerCase()] = a ?? b ?? c ?? ''; return ''; }); return o; }
function tags(html, name) { return html.match(new RegExp('<' + name + '\\b[^>]*>', 'gi')) || []; }

async function verifyPaid(sessionId, host) {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return { ok: false, reason: 'Payments are not activated on this deployment yet (server has no Stripe key). Nothing was charged by us.' };
  if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId)) return { ok: false, reason: 'Invalid session id.' };
  const r = await fetch('https://api.stripe.com/v1/checkout/sessions/' + encodeURIComponent(sessionId), { headers: { authorization: 'Bearer ' + key } });
  if (!r.ok) return { ok: false, reason: 'Could not verify payment with Stripe.' };
  const s = await r.json();
  const expectedLink = process.env.SHIPSMOKE_PAYMENT_LINK_ID;
  if (s.payment_status !== 'paid') return { ok: false, reason: 'Payment not completed.' };
  if (expectedLink && s.payment_link !== expectedLink) return { ok: false, reason: 'Session is not for ShipSmoke.' };
  const ref = String(s.client_reference_id || '');
  if (ref !== host.replace(/[^a-zA-Z0-9]/g, '_')) return { ok: false, reason: 'This payment was for a different site (' + ref + ').' };
  if (Date.now() / 1000 - s.created > 72 * 3600) return { ok: false, reason: 'Deep-scan pass expired (72 hours after purchase).' };
  return { ok: true };
}

async function pool(items, n, fn) { const out = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } })); return out; }

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  const q = new URL(req.url, 'http://x').searchParams;
  let target = (q.get('url') || '').trim();
  if (!/^https?:\/\//i.test(target)) target = 'https://' + target;
  let start; try { start = new URL(target); } catch { return res.status(400).json({ error: 'Enter a valid URL.' }); }
  if (!(await safeHost(start.hostname))) return res.status(400).json({ error: 'That host is not public or does not resolve.' });
  let paid = false, paidNote = null;
  if (q.get('session_id')) { const v = await verifyPaid(q.get('session_id'), start.hostname); paid = v.ok; if (!v.ok) paidNote = v.reason; }
  const maxPages = paid ? PAID_PAGES : FREE_PAGES, maxChecks = paid ? MAX_LINK_CHECKS_PAID : MAX_LINK_CHECKS_FREE;
  const deadline = Date.now() + (paid ? 50000 : 22000);
  const origin = start.origin, queue = [start.href.split('#')[0]], seen = new Set(queue), pages = [], issues = [];
  const linkRefs = new Map(); // url -> first page that references it
  const add = (sev, page, msg) => issues.push({ sev, page, msg });

  while (queue.length && pages.length < maxPages && Date.now() < deadline) {
    const batch = queue.splice(0, 5);
    await Promise.all(batch.map(async (url) => {
      const f = await timedFetch(url, {}, 9000);
      const pg = { url, status: f.status, ms: f.ms, bytes: 0 };
      pages.push(pg);
      if (!f.r) { add('high', url, 'Page failed to load (' + (f.error || 'error') + ').'); return; }
      if (f.status >= 400) { add('high', url, 'Page returns HTTP ' + f.status + '.'); return; }
      const ct = f.r.headers.get('content-type') || '';
      if (!ct.includes('html')) return;
      const html = (await f.r.text()).slice(0, 2_000_000); pg.bytes = html.length;
      const t = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1];
      pg.title = t ? t.trim().slice(0, 120) : '';
      if (!t || !t.trim()) add('med', url, 'Missing <title>.');
      const metas = tags(html, 'meta').map(attrs);
      if (!metas.some(m => (m.name || '').toLowerCase() === 'description' && (m.content || '').trim())) add('low', url, 'Missing meta description.');
      if (!metas.some(m => (m.name || '').toLowerCase() === 'viewport')) add('med', url, 'No viewport meta tag: page will render zoomed-out on phones.');
      if (pages.length === 1 && !metas.some(m => (m.property || '').toLowerCase() === 'og:image')) add('low', url, 'No og:image: links shared on X/Slack/iMessage show no preview image.');
      if (!/<html[^>]*\blang=/i.test(html)) add('low', url, 'Missing lang attribute on <html>.');
      const h1 = (html.match(/<h1\b/gi) || []).length; if (h1 === 0) add('low', url, 'No <h1> heading.');
      const noAlt = tags(html, 'img').map(attrs).filter(a => !('alt' in a)).length; if (noAlt) add('low', url, noAlt + ' image(s) without alt text.');
      const dead = tags(html, 'a').map(attrs).filter(a => !a.href || a.href === '#' || /^javascript:/i.test(a.href)).length;
      const emptyBtns = (html.match(/<button\b[^>]*>\s*<\/button>/gi) || []).length;
      if (dead) add('med', url, dead + ' link(s) go nowhere (href="#", empty, or javascript:). Check they have a working click handler.');
      if (emptyBtns) add('low', url, emptyBtns + ' button(s) with no label (screen readers announce nothing).');
      for (const fm of tags(html, 'form').map(attrs)) {
        if (!fm.action && !fm.onsubmit) add('low', url, 'A <form> has no action attribute: it relies on JavaScript; test that it really submits.');
        else if (fm.action && !/^(javascript:|#)/i.test(fm.action)) { try { const a = new URL(fm.action, url).href; if (!linkRefs.has(a)) linkRefs.set(a, { page: url, kind: 'form action' }); } catch {} }
      }
      if (url.startsWith('https:')) { const mixed = (html.match(/(src|href)\s*=\s*["']http:\/\/[^"']+\.(js|css|png|jpe?g|gif|svg|webp)/gi) || []).length; if (mixed) add('med', url, mixed + ' asset(s) loaded over insecure http:// (mixed content, browsers may block).'); }
      const refs = [];
      for (const a of tags(html, 'a').map(attrs)) if (a.href) refs.push([a.href, 'link']);
      for (const s of tags(html, 'script').map(attrs)) if (s.src) refs.push([s.src, 'script']);
      for (const l of tags(html, 'link').map(attrs)) if (l.href && /stylesheet|icon|preload|manifest/i.test(l.rel || '')) refs.push([l.href, 'asset']);
      for (const i of tags(html, 'img').map(attrs)) if (i.src && !i.src.startsWith('data:')) refs.push([i.src, 'image']);
      for (const [href, kind] of refs) {
        if (/^(mailto:|tel:|javascript:|#|data:|sms:)/i.test(href)) continue;
        let abs; try { abs = new URL(href, url); } catch { continue; }
        abs.hash = ''; const s = abs.href;
        if (!linkRefs.has(s)) linkRefs.set(s, { page: url, kind });
        if (kind === 'link' && abs.origin === origin && !seen.has(s) && !/\.(pdf|zip|png|jpe?g|gif|svg|webp|mp4|mp3|css|js|xml|txt|ico)$/i.test(abs.pathname)) { seen.add(s); queue.push(s); }
      }
    }));
  }
  const crawled = new Map(pages.map(p => [p.url, p.status]));
  const toCheck = [...linkRefs.entries()].filter(([u]) => !crawled.has(u)).slice(0, maxChecks);
  const results = await pool(toCheck, 10, async ([u, ref]) => {
    if (Date.now() > deadline + 8000) return null;
    let f = await timedFetch(u, { method: 'HEAD' }, 6000);
    if (f.status >= 400 || f.status === 0) f = await timedFetch(u, { method: 'GET' }, 7000);
    return { u, ref, status: f.status, error: f.error };
  });
  let broken = 0;
  for (const x of results) { if (!x) continue;
    if (x.status === 404 || x.status === 410 || (x.status >= 500) || (x.status === 0 && x.error !== 'blocked')) { broken++; add(x.ref.kind === 'link' ? 'high' : 'high', x.ref.page, 'Broken ' + x.ref.kind + ' -> ' + x.u + ' (' + (x.status || x.error) + ')'); }
  }
  // site-level checks
  const [robots, sitemap, fav, rootH] = await Promise.all([timedFetch(origin + '/robots.txt', {}, 5000), timedFetch(origin + '/sitemap.xml', {}, 5000), timedFetch(origin + '/favicon.ico', { method: 'HEAD' }, 5000), timedFetch(origin + '/', { method: 'GET' }, 6000)]);
  if (robots.status !== 200) add('low', origin, 'No robots.txt (HTTP ' + robots.status + ').');
  if (sitemap.status !== 200) add('low', origin, 'No sitemap.xml (HTTP ' + sitemap.status + '): search engines discover pages slower.');
  if (fav.status >= 400 || fav.status === 0) add('low', origin, 'No /favicon.ico (browsers request it; some show a blank tab icon).');
  if (rootH.r) { const h = rootH.r.headers;
    if (origin.startsWith('https') && !h.get('strict-transport-security')) add('low', origin, 'No Strict-Transport-Security header.');
    if (!h.get('x-content-type-options')) add('low', origin, 'No X-Content-Type-Options: nosniff header.');
    if (!h.get('content-security-policy')) add('low', origin, 'No Content-Security-Policy header.'); }
  const http404 = await timedFetch(origin + '/shipsmoke-404-probe-' + Date.now(), {}, 5000);
  if (http404.status === 200) add('med', origin, 'Unknown URLs return HTTP 200 instead of 404 ("soft 404"): broken links look fine to monitors and search engines.');
  const slow = pages.filter(p => p.ms > 3000); if (slow.length) add('med', origin, slow.length + ' page(s) took over 3 s to respond.');
  const order = { high: 0, med: 1, low: 2 }; issues.sort((a, b) => order[a.sev] - order[b.sev]);
  const counts = { high: issues.filter(i => i.sev === 'high').length, med: issues.filter(i => i.sev === 'med').length, low: issues.filter(i => i.sev === 'low').length };
  const score = Math.max(0, 100 - counts.high * 8 - counts.med * 3 - counts.low * 1);
  res.status(200).json({ site: origin, paid, paidNote, limits: { maxPages, maxChecks }, pagesCrawled: pages.length, linksChecked: results.filter(Boolean).length, moreToCrawl: queue.length > 0, score, counts, issues: paid ? issues : issues.slice(0, 25), hiddenIssues: paid ? 0 : Math.max(0, issues.length - 25), pages: pages.map(p => ({ url: p.url, status: p.status, ms: p.ms, title: p.title })), checkedAt: new Date().toISOString(), notChecked: 'JavaScript runtime errors and click handlers are not executed; this is an HTTP-level crawl.' });
};
