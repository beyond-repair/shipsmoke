// Deploy Smoke Test & Regression Diff — Apify Actor
// Crawls a public site you control after a deploy, finds what broke, and diffs against the previous run
// so you see only NEW problems (and what got fixed). Plain HTTP crawler, no browser.
import { Actor, log } from 'apify';
import dns from 'node:dns/promises';
import net from 'node:net';
import crypto from 'node:crypto';

const UA = 'DeploySmokeTestBot/1.0 (+https://apify.com/atomicdreamlabs/deploy-smoke-test)';
const UA_TOKEN = 'deploysmoketestbot';

// ---------- network safety (no private / internal targets) ----------
function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const p = ip.split('.').map(Number);
    return p[0] === 10 || p[0] === 127 || p[0] === 0 || (p[0] === 169 && p[1] === 254) ||
      (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) ||
      (p[0] === 100 && p[1] >= 64 && p[1] <= 127) || (p[0] === 198 && (p[1] === 18 || p[1] === 19)) || p[0] >= 224;
  }
  const l = ip.toLowerCase();
  return l === '::1' || l === '::' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80') || l.startsWith('::ffff:');
}
const hostCache = new Map();
// ALLOW_PRIVATE_HOSTS=1 is for local fixture tests only; it is not an Actor input.
const ALLOW_PRIVATE = process.env.ALLOW_PRIVATE_HOSTS === '1' && !process.env.APIFY_IS_AT_HOME;
async function safeHost(hostname) {
  if (ALLOW_PRIVATE) return true;
  if (hostCache.has(hostname)) return hostCache.get(hostname);
  let ok;
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) ok = false;
  else if (net.isIP(hostname)) ok = !isPrivateIp(hostname);
  else { try { const a = await dns.lookup(hostname, { all: true }); ok = a.length > 0 && a.every((x) => !isPrivateIp(x.address)); } catch { ok = false; } }
  hostCache.set(hostname, ok);
  return ok;
}
async function timedFetch(url, { method = 'GET', timeoutMs = 15000 } = {}) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), timeoutMs); const t0 = Date.now();
  const hops = [];
  try {
    let cur = url, r;
    for (let hop = 0; hop < 8; hop++) {
      const cu = new URL(cur);
      if (!['http:', 'https:'].includes(cu.protocol) || !(await safeHost(cu.hostname))) return { status: 0, error: 'blocked (non-public host)', ms: 0, hops };
      r = await fetch(cur, { method, redirect: 'manual', signal: ac.signal, headers: { 'user-agent': UA, accept: method === 'HEAD' ? '*/*' : 'text/html,application/xhtml+xml,*/*;q=0.8' } });
      const loc = r.headers.get('location');
      if (r.status >= 300 && r.status < 400 && loc) { hops.push(r.status); try { await r.body?.cancel(); } catch {} cur = new URL(loc, cur).href; continue; }
      break;
    }
    if (r.status >= 300 && r.status < 400) return { r, status: r.status, ms: Date.now() - t0, finalUrl: cur, hops, error: 'too many redirects' };
    return { r, status: r.status, ms: Date.now() - t0, finalUrl: cur, hops };
  } catch (e) { return { status: 0, error: e?.name === 'AbortError' ? 'timeout' : ('network error: ' + (e?.cause?.code || e?.message || 'unknown')), ms: Date.now() - t0, hops }; }
  finally { clearTimeout(t); }
}

// ---------- tiny HTML helpers (regex; good enough for smoke checks) ----------
function attrs(tag) { const o = {}; tag.replace(/([a-zA-Z:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g, (_, k, __, a, b, c) => { o[k.toLowerCase()] = a ?? b ?? c ?? ''; return ''; }); return o; }
function tags(html, name) { return html.match(new RegExp('<' + name + '\\b[^>]*>', 'gi')) || []; }
function decodeEntities(s) { return s.replace(/&amp;/g, '&').replace(/&#x2F;/gi, '/').replace(/&#47;/g, '/'); }
const SKIP_EXT = /\.(pdf|zip|gz|tar|rar|7z|exe|dmg|mp4|mp3|mov|avi|webm|woff2?|ttf|eot|png|jpe?g|gif|svg|webp|ico|css|js|json|xml|txt)$/i;

// ---------- robots.txt (RFC 9309 subset: group match, Allow/Disallow, longest match, * and $) ----------
function parseRobots(txt) {
  const groups = []; let cur = null, lastWasUA = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim(); if (!line) continue;
    const i = line.indexOf(':'); if (i < 0) continue;
    const k = line.slice(0, i).trim().toLowerCase(), v = line.slice(i + 1).trim();
    if (k === 'user-agent') { if (!cur || !lastWasUA) { cur = { agents: [], rules: [] }; groups.push(cur); } cur.agents.push(v.toLowerCase()); lastWasUA = true; }
    else { lastWasUA = false; if (cur && (k === 'allow' || k === 'disallow')) cur.rules.push({ allow: k === 'allow', path: v }); }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== '*' && UA_TOKEN.includes(a)));
  const use = mine.length ? mine : groups.filter((g) => g.agents.includes('*'));
  const rules = use.flatMap((g) => g.rules).filter((r) => r.path !== '' || r.allow);
  const toRe = (p) => new RegExp('^' + p.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
  const compiled = rules.map((r) => ({ ...r, re: toRe(r.path), len: r.path.length }));
  return {
    allowed(pathAndQuery) {
      let best = null;
      for (const r of compiled) if (r.re.test(pathAndQuery) && (!best || r.len > best.len || (r.len === best.len && r.allow))) best = r;
      return !best || best.allow;
    },
    blocksEverything: compiled.some((r) => !r.allow && r.path === '/') && !compiled.some((r) => r.allow && r.path.length > 1),
  };
}

async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } })); }

// ---------- charging ----------
let chargeLimitReached = false;
async function charge(eventName, count = 1) {
  if (chargeLimitReached) return false;
  try {
    const res = await Actor.charge({ eventName, count });
    if (res?.eventChargeLimitReached) { chargeLimitReached = true; log.warning('Maximum cost per run reached; stopping early. Raise "Max cost per run" to scan more.'); }
  } catch (e) { log.debug('charge skipped: ' + e.message); }
  return !chargeLimitReached;
}

// ---------- one site ----------
async function scanSite(startUrl, opt) {
  const start = new URL(startUrl); start.hash = '';
  const origin = start.origin; const host = start.hostname;
  const issues = []; const pages = [];
  const add = (severity, type, page, message, extra = {}) => issues.push({ severity, type, page, message, ...extra });
  if (!(await safeHost(host))) { add('high', 'site_unreachable', start.href, 'Host is not public or does not resolve.'); return { start, pages, issues, linksChecked: 0, skippedByRobots: 0, crawledUrls: [], checkedTargets: [] }; }

  // robots.txt
  let robots = { allowed: () => true, blocksEverything: false };
  const rf = await timedFetch(origin + '/robots.txt', { timeoutMs: opt.timeoutMs });
  if (rf.r && rf.status === 200) {
    const txt = (await rf.r.text()).slice(0, 500000);
    robots = parseRobots(txt);
    if (robots.blocksEverything) add('high', 'robots_blocks_all', origin + '/robots.txt', 'robots.txt disallows the whole site ("Disallow: /") for all crawlers — common staging setting leaked to production; search engines will drop the site.');
  } else if (rf.r) { try { await rf.r.body?.cancel(); } catch {} }
  const obeyRobots = opt.respectRobotsTxt;

  const queue = [start.href]; const seen = new Set(queue); const referrer = new Map();
  const linkRefs = new Map(); // url -> {page, kind}
  const deadline = Date.now() + opt.maxSecondsPerSite * 1000;
  let skippedByRobots = 0;

  while (queue.length && pages.length < opt.maxPagesPerSite && Date.now() < deadline && !chargeLimitReached) {
    const batch = queue.splice(0, Math.min(opt.concurrency, opt.maxPagesPerSite - pages.length));
    const discovered = batch.map(() => []);
    await Promise.all(batch.map(async (url, bi) => {
      const u = new URL(url);
      if (obeyRobots && !robots.allowed(u.pathname + u.search)) { skippedByRobots++; return; }
      let f = await timedFetch(url, { timeoutMs: opt.timeoutMs });
      if (!f.r && !String(f.error).startsWith('blocked')) { await new Promise((r) => setTimeout(r, 2000)); f = await timedFetch(url, { timeoutMs: opt.timeoutMs }); } // one retry for transient network errors
      const pg = { url, status: f.status, ms: f.ms, title: '' };
      pages.push(pg);
      await charge('page-scanned');
      const from = referrer.get(url);
      if (!f.r) { add('high', 'page_failed', from || url, 'Page failed to load (' + (f.error || 'error') + '): ' + url, { status: 0, target: url }); return; }
      if (f.status >= 400) { add('high', 'page_http_error', from || url, (from ? 'Internal link to a page that returns HTTP ' : 'Start page returns HTTP ') + f.status + ': ' + url, { status: f.status, target: url }); try { await f.r.body?.cancel(); } catch {} return; }
      if (f.finalUrl && new URL(f.finalUrl).origin !== origin) { try { await f.r.body?.cancel(); } catch {} return; }
      if (f.ms > opt.slowPageMs) add('med', 'slow_page', url, 'Page took ' + f.ms + ' ms to respond (threshold ' + opt.slowPageMs + ' ms).', { status: f.status });
      const xrt = (f.r.headers.get('x-robots-tag') || '').toLowerCase();
      const ct = f.r.headers.get('content-type') || '';
      if (!ct.includes('html')) { try { await f.r.body?.cancel(); } catch {} return; }
      const fullHtml = await f.r.text();
      const truncated = fullHtml.length > 3_000_000;
      const rawHtml = truncated ? fullHtml.slice(0, 3_000_000) : fullHtml;
      if (truncated) add('med', 'html_too_large', url, 'HTML document is ' + (fullHtml.length / 1e6).toFixed(1) + ' MB (slow on mobile). Only the first 3 MB were analyzed.', { count: fullHtml.length });
      const scriptTags = tags(rawHtml, 'script');
      // strip comments, inline scripts, styles and templates so markup inside JS strings is not mistaken for links
      const html = rawHtml.replace(/<!--[\s\S]*?-->/g, '').replace(/(<script\b[^>]*>)[\s\S]*?(<\/script>|$)/gi, '$1</script>').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '').replace(/<template\b[^>]*>[\s\S]*?<\/template>/gi, '');
      const noComments = rawHtml.replace(/<!--[\s\S]*?-->/g, '');
      // HTML-parser-like scan: each <script> runs to the next </script>; anything inside (even "<script") is script text
      let opens = 0, closes = 0, unclosed = false;
      for (let pos = 0; ;) {
        const o = noComments.slice(pos).search(/<script\b/i); if (o < 0) break;
        opens++; const from = pos + o + 7;
        const c = noComments.slice(from).search(/<\/script\s*>/i);
        if (c < 0) { unclosed = true; break; }
        closes++; pos = from + c + 9;
      }
      if (unclosed && !truncated) add('high', 'unclosed_script', url, 'A <script> tag is never closed (' + opens + ' opening, ' + closes + ' closing; an escaped "<\\/script>" outside JS does not close it). The browser treats the rest of the page as JavaScript, which usually throws a SyntaxError and breaks all inline JS on the page.');
      const t = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1];
      pg.title = t ? t.trim().slice(0, 160) : '';
      const metas = tags(html, 'meta').map(attrs);
      const robotsMeta = metas.filter((m) => ['robots', 'googlebot'].includes((m.name || '').toLowerCase())).map((m) => (m.content || '').toLowerCase()).join(',');
      if (/noindex/.test(robotsMeta) || /noindex/.test(xrt)) add('high', 'noindex', url, 'Page is set to noindex (' + (/noindex/.test(xrt) ? 'X-Robots-Tag header' : 'meta robots') + ') — search engines will not index it. Intended?');
      if (opt.seoChecks) {
        if (!pg.title) add('med', 'missing_title', url, 'Missing or empty <title>.');
        if (!metas.some((m) => (m.name || '').toLowerCase() === 'description' && (m.content || '').trim())) add('low', 'missing_meta_description', url, 'Missing meta description.');
        if (!metas.some((m) => (m.name || '').toLowerCase() === 'viewport')) add('med', 'missing_viewport', url, 'No viewport meta tag: page renders zoomed-out on phones.');
        if (url === start.href && !metas.some((m) => (m.property || '').toLowerCase() === 'og:image')) add('low', 'missing_og_image', url, 'No og:image: shared links on X/Slack/iMessage show no preview image.');
        if (!/<html[^>]*\blang=/i.test(html)) add('low', 'missing_lang', url, 'Missing lang attribute on <html>.');
        if (!/<h1\b/i.test(html)) add('low', 'missing_h1', url, 'No <h1> heading.');
        const noAlt = tags(html, 'img').map(attrs).filter((a) => !('alt' in a)).length;
        if (noAlt) add('low', 'img_missing_alt', url, noAlt + ' image(s) without alt text.', { count: noAlt });
        const canon = tags(html, 'link').map(attrs).find((l) => (l.rel || '').toLowerCase() === 'canonical');
        if (canon?.href) { try { const ch = new URL(decodeEntities(canon.href), url); if (ch.hostname !== host && ch.hostname.replace(/^www\./, '') !== host.replace(/^www\./, '')) add('high', 'canonical_other_host', url, 'Canonical URL points to a different host (' + ch.hostname + ') — often a staging/preview domain left in production.', { target: ch.href }); } catch {} }
      }
      const anchors = tags(html, 'a').map(attrs);
      const dead = anchors.filter((a) => a.href === undefined ? false : (!a.href.trim() || a.href.trim() === '#' || /^javascript:/i.test(a.href))).length;
      if (dead) add('med', 'dead_link_href', url, dead + ' link(s) go nowhere (href="#", empty, or javascript:). Check they have a working click handler.', { count: dead });
      const emptyBtns = (html.match(/<button\b[^>]*>\s*<\/button>/gi) || []).filter((b) => !/\b(aria-label|aria-labelledby|title)\s*=/i.test(b)).length;
      if (emptyBtns) add('low', 'empty_button', url, emptyBtns + ' button(s) with no label.', { count: emptyBtns });
      if (url.startsWith('https:')) {
        const mixed = (html.match(/(src|href)\s*=\s*["']http:\/\/[^"']+\.(js|css|png|jpe?g|gif|svg|webp)/gi) || []).length;
        if (mixed) add('med', 'mixed_content', url, mixed + ' asset(s) loaded over insecure http:// (browsers may block them).', { count: mixed });
      }
      const refs = [];
      for (const a of anchors) if (a.href) refs.push([a.href, 'link']);
      for (const s of scriptTags.map(attrs)) if (s.src) refs.push([s.src, 'script']);
      for (const l of tags(html, 'link').map(attrs)) if (l.href && /stylesheet|icon|preload|manifest/i.test(l.rel || '')) refs.push([l.href, 'asset']);
      for (const i of tags(html, 'img').map(attrs)) if (i.src && !i.src.startsWith('data:')) refs.push([i.src, 'image']);
      for (const fm of tags(html, 'form').map(attrs)) if (fm.action && !/^(javascript:|#)/i.test(fm.action)) refs.push([fm.action, 'form action']);
      for (const [rawHref, kind] of refs) {
        const href = decodeEntities(rawHref.trim());
        if (/^(mailto:|tel:|javascript:|#|data:|sms:|blob:)/i.test(href)) continue;
        let abs; try { abs = new URL(href, url); } catch { continue; }
        if (!['http:', 'https:'].includes(abs.protocol)) continue;
        abs.hash = ''; const s = abs.href;
        if (!linkRefs.has(s)) linkRefs.set(s, { page: url, kind });
        if (kind === 'link' && abs.origin === origin && !SKIP_EXT.test(abs.pathname)) discovered[bi].push(s);
      }
    }));
    // enqueue in deterministic order (batch order, then document order) so repeated runs cover the same pages
    batch.forEach((url, bi) => { for (const s of discovered[bi]) if (!seen.has(s)) { seen.add(s); referrer.set(s, url); queue.push(s); } });
  }

  // verify links/assets not already crawled as pages
  const crawled = new Map(pages.map((p) => [p.url, p]));
  const toCheck = [...linkRefs.entries()].filter(([u]) => !crawled.has(u))
    .filter(([u]) => opt.checkExternalLinks || new URL(u).origin === origin)
    .filter(([u]) => !(obeyRobots && new URL(u).origin === origin && !robots.allowed(new URL(u).pathname + new URL(u).search)))
    .sort((a, b) => (a[1].kind === 'link') - (b[1].kind === 'link')) // assets first: broken JS/CSS/images matter most after a deploy
    .slice(0, opt.maxLinkChecksPerSite);
  let linksChecked = 0; const checkedTargets = [];
  await pool(toCheck, opt.concurrency, async ([u, ref]) => {
    if (chargeLimitReached || Date.now() > deadline + 60000) return;
    let f = await timedFetch(u, { method: 'HEAD', timeoutMs: opt.timeoutMs });
    if (f.r && [403, 405, 501].includes(f.status)) f = await timedFetch(u, { method: 'GET', timeoutMs: opt.timeoutMs });
    else if (!f.r && !String(f.error).startsWith('blocked')) { await new Promise((r) => setTimeout(r, 1500)); f = await timedFetch(u, { method: 'GET', timeoutMs: opt.timeoutMs }); } // one retry for transient network errors
    try { await f.r?.body?.cancel(); } catch {}
    linksChecked++; checkedTargets.push(u); await charge('link-verified');
    const external = new URL(u).origin !== origin;
    const isAsset = ref.kind !== 'link';
    if (!f.r || f.status >= 400) {
      // 401/403/429 from external sites usually mean bot protection, not a broken link
      const soft = external && [401, 403, 429, 999].includes(f.status);
      const sev = soft ? 'low' : (isAsset && !external ? 'high' : external ? 'med' : 'high');
      const what = isAsset ? 'Broken ' + ref.kind : (external ? 'Broken external link' : 'Broken internal link');
      add(sev, isAsset ? 'broken_asset' : (external ? 'broken_external_link' : 'broken_internal_link'), ref.page,
        what + ': ' + u + ' → ' + (f.status ? 'HTTP ' + f.status : (f.error || 'failed')) + (soft ? ' (may be bot protection on that site; check manually)' : ''), { target: u, status: f.status, linkKind: ref.kind });
    } else if (f.hops.length >= 3) {
      add('low', 'redirect_chain', ref.page, 'Link goes through ' + f.hops.length + ' redirects: ' + u, { target: u, status: f.status });
    }
  });

  return { start, pages, issues, linksChecked, skippedByRobots, robotsBlocksAll: robots.blocksEverything, crawledUrls: pages.filter((p) => p.status >= 200 && p.status < 400).map((p) => p.url), checkedTargets };
}

const fp = (i) => crypto.createHash('sha1').update([i.type, i.page, i.target || '', i.type.startsWith('broken') || i.type.startsWith('page') ? '' : i.message.replace(/\d+/g, '#')].join('|')).digest('hex').slice(0, 16);
const SEV_RANK = { high: 3, med: 2, low: 1 };

await Actor.init();
try {
  const input = (await Actor.getInput()) || {};
  const startUrls = (input.startUrls || []).map((s) => (typeof s === 'string' ? s : s.url)).filter(Boolean)
    .map((s) => (/^https?:\/\//i.test(s.trim()) ? s.trim() : 'https://' + s.trim()));
  if (!startUrls.length) throw new Error('Add at least one URL in "startUrls".');
  const opt = {
    maxPagesPerSite: Math.max(1, Math.min(2000, input.maxPagesPerSite ?? 50)),
    maxLinkChecksPerSite: Math.max(0, Math.min(10000, input.maxLinkChecksPerSite ?? 300)),
    checkExternalLinks: input.checkExternalLinks ?? true,
    seoChecks: input.seoChecks ?? true,
    respectRobotsTxt: input.respectRobotsTxt ?? true,
    concurrency: Math.max(1, Math.min(10, input.concurrency ?? 5)),
    timeoutMs: Math.max(3, Math.min(60, input.requestTimeoutSecs ?? 15)) * 1000,
    slowPageMs: Math.max(500, input.slowPageMs ?? 3000),
    maxSecondsPerSite: Math.max(30, Math.min(3000, input.maxSecondsPerSite ?? 300)),
  };
  const compare = input.compareWithPreviousRun ?? true;
  const minSev = SEV_RANK[input.minSeverity || 'low'] || 1;
  const onlyNew = !!input.outputOnlyNewIssues;
  const failOn = input.failRunOn || 'never'; // never | newHigh | anyHigh
  const baselineStore = compare ? await Actor.openKeyValueStore(input.baselineStoreName || 'deploy-smoke-test-baselines') : null;

  const summaries = []; let shouldFail = false;
  for (const su of startUrls) {
    let site; try { site = new URL(su); } catch { log.error('Invalid URL skipped: ' + su); continue; }
    log.info('Scanning ' + site.href);
    const res = await scanSite(site.href, opt);
    const scannedAt = new Date().toISOString();
    const bkey = 'baseline-' + crypto.createHash('sha1').update(site.origin + (input.baselineLabel || '')).digest('hex').slice(0, 20);
    const prev = baselineStore ? await baselineStore.getValue(bkey) : null;
    const prevMap = new Map((prev?.issues || []).map((x) => [x.fp, x]));
    const prevPages = new Set(prev?.crawledUrls || []); const nowPages = new Set(res.crawledUrls);
    const comparable = (page) => !prev?.crawledUrls || prevPages.has(page); // page was scanned last time too
    const nowFps = new Set();
    const items = res.issues.map((i) => {
      const f = fp(i); nowFps.add(f);
      const p = prevMap.get(f);
      return { site: site.origin, scannedAt, severity: i.severity, type: i.type, isNew: prev ? (p ? false : comparable(i.page) ? true : null) : null, firstSeenAt: p?.firstSeenAt || scannedAt,
        page: i.page, target: i.target ?? null, status: i.status ?? null, linkKind: i.linkKind ?? null, count: i.count ?? null, message: i.message, fingerprint: f };
    });
    // only call an issue fixed if the page it was found on was scanned again this run
    // ...and, for link issues, only if that target was checked again (link budgets can cover different links per run)
    const nowTargets = new Set([...res.checkedTargets, ...res.crawledUrls]);
    const fixed = prev ? (prev.issues || []).filter((x) => !nowFps.has(x.fp) && nowPages.has(x.page) && (!x.target || nowTargets.has(x.target))) : [];
    const out = items.filter((i) => SEV_RANK[i.severity] >= minSev && (!onlyNew || i.isNew !== false))
      .sort((a, b) => SEV_RANK[b.severity] - SEV_RANK[a.severity]);
    if (out.length) await Actor.pushData(out);
    const fixedItems = fixed.filter((x) => SEV_RANK[x.severity] >= minSev).map((x) => ({ site: site.origin, scannedAt, severity: x.severity, type: 'fixed:' + x.type, isNew: false, firstSeenAt: x.firstSeenAt, page: x.page, target: x.target ?? null, status: null, linkKind: null, count: null, message: 'FIXED since previous run: ' + x.message, fingerprint: x.fp }));
    if (fixedItems.length && input.includeFixedIssues !== false) await Actor.pushData(fixedItems);

    const bySev = (arr) => ({ high: arr.filter((i) => i.severity === 'high').length, med: arr.filter((i) => i.severity === 'med').length, low: arr.filter((i) => i.severity === 'low').length });
    const newOnes = prev ? items.filter((i) => i.isNew) : [];
    const summary = {
      site: site.origin, startUrl: site.href, scannedAt,
      verdict: items.some((i) => i.severity === 'high') ? 'FAIL' : items.some((i) => i.severity === 'med') ? 'WARN' : 'PASS',
      pagesScanned: res.pages.length, linksVerified: res.linksChecked, pagesSkippedByRobotsTxt: res.skippedByRobots || 0,
      issues: bySev(items), comparedWithPreviousRun: !!prev, previousRunAt: prev?.scannedAt || null,
      newIssues: prev ? bySev(newOnes) : null, fixedIssues: prev ? fixed.length : null,
      slowestPages: [...res.pages].sort((a, b) => b.ms - a.ms).slice(0, 5).map((p) => ({ url: p.url, ms: p.ms, status: p.status })),
      stoppedEarlyByCostLimit: chargeLimitReached,
    };
    summaries.push(summary);
    if (baselineStore && !chargeLimitReached) {
      // carry forward previous issues that were neither seen again nor verified fixed (page/link not re-checked this run)
      const fixedFps = new Set(fixed.map((x) => x.fp));
      const carried = prev ? (prev.issues || []).filter((x) => !nowFps.has(x.fp) && !fixedFps.has(x.fp)) : [];
      await baselineStore.setValue(bkey, { site: site.origin, scannedAt, crawledUrls: [...new Set([...(prev?.crawledUrls || []), ...res.crawledUrls])],
        issues: [...items.map((i) => ({ fp: i.fingerprint, type: i.type, severity: i.severity, page: i.page, target: i.target, message: i.message, firstSeenAt: i.firstSeenAt })), ...carried] });
    }
    if (failOn === 'anyHigh' && summary.issues.high > 0) shouldFail = true;
    if (failOn === 'newHigh' && (prev ? summary.newIssues.high > 0 : summary.issues.high > 0)) shouldFail = true;
    log.info(site.origin + ': ' + summary.verdict + ' — ' + summary.pagesScanned + ' pages, ' + summary.linksVerified + ' links, issues ' + JSON.stringify(summary.issues) + (prev ? ', new ' + JSON.stringify(summary.newIssues) + ', fixed ' + fixed.length : ' (first run: baseline saved)'));
    if (chargeLimitReached) break;
  }
  await Actor.setValue('OUTPUT', summaries.length === 1 ? summaries[0] : { sites: summaries });
  if (shouldFail) { await Actor.fail('Smoke test failed: high-severity issues found (failRunOn=' + failOn + '). See dataset and OUTPUT.'); }
} catch (e) {
  log.exception(e, 'Run failed');
  await Actor.fail(e.message);
}
await Actor.exit();
