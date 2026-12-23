// Local fixture: serves site version v1 (healthy) or v2 (a "bad deploy") to test the regression diff.
import http from 'node:http';
const v = process.argv[2] || 'v1'; const port = Number(process.argv[3] || 8765);
const page = (title, body, extraHead = '') => '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>' + title + '</title><meta name="description" content="d"><meta name="viewport" content="width=device-width"><meta property="og:image" content="/og.png">' + extraHead + '</head><body><h1>' + title + '</h1>' + body + '</body></html>';
const routes = {
  v1: {
    '/': page('Home', '<a href="/pricing">Pricing</a> <a href="/docs">Docs</a><img src="/logo.png" alt="logo"><script src="/app.js"><\/script>'),
    '/pricing': page('Pricing', '<a href="/">Home</a><a href="/signup">Sign up</a>'),
    '/docs': page('Docs', '<a href="/">Home</a>'),
    '/signup': page('Sign up', '<form action="/api/signup"><button>Go</button></form>'),
  },
  v2: {
    '/': page('Home', '<a href="/pricing">Pricing</a> <a href="/docs">Docs</a> <a href="#">Book a demo</a><img src="/logo-new.png" alt="logo"><script src="/app.js"><\/script>'),
    '/pricing': page('Pricing', '<a href="/">Home</a><a href="/sign-up">Sign up</a>', '<meta name="robots" content="noindex">'),
    '/docs': page('Docs', '<a href="/">Home</a>', '<link rel="canonical" href="https://staging-preview.example.com/docs">'),
  },
};
const assets = { '/logo.png': 'image/png', '/og.png': 'image/png', '/app.js': 'text/javascript', '/api/signup': 'text/plain' };
http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  if (p === '/robots.txt') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('User-agent: *\nAllow: /\n'); }
  if (routes[v][p]) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(req.method === 'HEAD' ? '' : routes[v][p]); }
  if (assets[p]) { res.writeHead(200, { 'content-type': assets[p] }); return res.end(''); }
  res.writeHead(404, { 'content-type': 'text/html' }); res.end('not found');
}).listen(port, () => console.log('fixture ' + v + ' on ' + port));
