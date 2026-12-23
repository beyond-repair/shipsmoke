# Deploy Smoke Test & Broken Link Regression Diff

**Find out what your last deploy broke, in about a minute.** Give it your site's URL. It crawls your pages and checks every link, script, stylesheet and image. It also catches the deploy mistakes that standard link checkers miss. Then it **compares the results with the previous run**, so you see only the problems that are **new**, and what got **fixed**.

Run it on a schedule, after every deploy (Apify API, webhook or GitHub Action), or by hand. You can set it to **fail the run** when a new high-severity problem appears, so your CI or Apify alerts can notify you.

## What it checks

| Severity | Check | Why it matters after a deploy |
|---|---|---|
| high | Internal pages returning 4xx/5xx, or failing to load | A renamed route or a deleted page |
| high | Broken internal images, scripts, stylesheets (and form actions) | Hashed asset names changed and an old reference stayed behind |
| high | Page set to **noindex** (meta robots or X-Robots-Tag) | A staging setting shipped to production |
| high | **robots.txt blocks the whole site** (`Disallow: /`) | The same staging leak, applied to the whole site |
| high | **Canonical URL points to another host** | A preview or staging domain left in `<link rel="canonical">` |
| high | **Unclosed `<script>` tag** | The browser treats the rest of the page as JavaScript, so inline JS breaks silently |
| med | Broken external links | The other site moved the page |
| med | Links that go nowhere (`href="#"`, empty, `javascript:`) | Placeholder buttons that never got wired up |
| med | Mixed content (http assets on https pages) | Browsers block these assets |
| med | Slow pages (default threshold 3 s), HTML over 3 MB | A performance regression |
| med | Missing viewport meta, missing `<title>` | Broken mobile layout or search results |
| low | Missing meta description, og:image, `lang`, `<h1>`, image alt text, unlabeled buttons, long redirect chains | Basic SEO and accessibility |
| low | External links returning 401/403/429/999 | Usually bot protection on the other site, so they are marked "check manually" instead of broken |

## Regression diff: what makes this different

Most link checkers re-list the same 40 known problems every run. This Actor saves a **baseline per site** in a named key-value store in *your* account (`deploy-smoke-test-baselines`). Each row then gets one of these values:

- `isNew: true`: not present in the previous run. **This is what your last deploy broke.**
- `isNew: false`: already known.
- `isNew: null`: the first run, or a page that wasn't scanned last time, so no comparison is possible.
- `type: "fixed:…"` rows: issues that disappeared. An issue only counts as fixed if its page (and, for link issues, its target) was checked again this run, so a smaller crawl doesn't report fake fixes.

Crawl order is deterministic, so repeated runs cover the same pages. Use `baselineLabel` to keep separate baselines, for example "staging" and "prod".

## Input example

```json
{
  "startUrls": [{ "url": "https://your-site.com/" }],
  "maxPagesPerSite": 100,
  "maxLinkChecksPerSite": 400,
  "checkExternalLinks": true,
  "compareWithPreviousRun": true,
  "outputOnlyNewIssues": false,
  "failRunOn": "newHigh"
}
```

## Output

**Dataset**: one row per issue, sorted by severity. Real row from a test run against a local fixture site where a "bad deploy" renamed the logo file:

```json
{
  "site": "http://127.0.0.1:8765",
  "severity": "high",
  "type": "broken_asset",
  "isNew": true,
  "page": "http://127.0.0.1:8765/",
  "target": "http://127.0.0.1:8765/logo-new.png",
  "status": 404,
  "linkKind": "image",
  "message": "Broken image: http://127.0.0.1:8765/logo-new.png → HTTP 404",
  "firstSeenAt": "2026-12-12T09:…Z",
  "fingerprint": "…"
}
```

**Key-value store `OUTPUT`**: a summary per site, with `verdict` (PASS / WARN / FAIL), `pagesScanned`, `linksVerified`, issue counts by severity, `newIssues`, `fixedIssues`, the five slowest pages, and whether the run stopped at your cost limit.

## Use it after every deploy

- **Schedule**: Apify Console → Schedules, for example every hour, with `outputOnlyNewIssues: true`.
- **CI / GitHub Actions**: call the Actor's run-sync endpoint after deploy with `failRunOn: "newHigh"`, then fail the job if the run status is `FAILED`.
- **Alerts**: add an Apify webhook or notification on "Run failed".

## Pricing (pay per event)

You pay only for work done. There's no subscription.

- **Page scanned**: $0.002 per HTML page crawled ($2 per 1,000 pages)
- **Link verified**: $0.0003 per link or asset checked ($0.30 per 1,000)
- Actor start: Apify's default synthetic event ($0.00005)

Typical cost: a 50-page site with 300 links costs about **$0.19** per run. Hourly checks on that site cost about $4.50 a month. Set "Max cost per run" in Apify and the Actor stops cleanly when it reaches the limit.

## Limits (please read)

- **Plain HTTP crawler, no browser.** It reads the HTML your server sends. Links that exist only after client-side JavaScript runs (pure SPA routing) are not discovered. It does not click buttons or run your JS, so it reports *likely* dead buttons (`href="#"`) rather than proving that they fail.
- It parses HTML with fast pattern matching, not a full DOM. Edge cases can produce false positives. Each row says exactly what was found, so you can check it.
- Only the first 3 MB of each HTML page are analyzed (bigger pages are flagged).
- External sites that block bots (LinkedIn, Stack Overflow, some CDNs) return 401/403/429/999. These are reported as **low** severity with a "check manually" note, not as broken.
- It respects your robots.txt by default (user agent token `DeploySmokeTestBot`). You can turn that off **for your own site**.
- Private, internal and localhost addresses are refused.
- **Only scan sites you own or are authorized to test.** Keep concurrency low for small servers.

## Support

Open an issue on the Actor's Issues tab. Built by Atomic Dream Labs.
