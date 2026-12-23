# Research and evidence: Deploy Smoke Test Actor (Dec 12, 2026)

Sources: Apify Store public API (https://api.apify.com/v2/store?search=… and /v2/acts/{id}), pulled Dec 12, 2026. "u30" = Apify's `totalUsers30Days`.

## Demand
- The Store has buyers for this category, with low review counts:
  - automation-lab/bulk-url-status-checker: 104 u30
  - smart-digital/complete-seo-audit-tool: 77 u30, 929 total users
  - khadinakbar/broken-link-checker: 41 u30
  - logiover/website-seo-audit-crawler: 34 u30
  - tidytools/seo-audit-crawler: 23 u30
  - josh99smith/pagespeed-insights-audit: 211 u30, and it wraps a free Google API
- Two X posts asked for a "test my app after every release" tool:
  - https://x.com/weswinder/status/2131161841472815605 ("i would pay for this on day one")
  - https://x.com/myselfbipul/status/2131426284064629207
- Background audit: newcomers rank on commercial keywords with 0–1 reviews: https://studio001.hashnode.dev/i-analyzed-1-384-apify-store-actors-to-see-how-2026-indie-creators-reach-5-000-monthly-users-real-api-data

## Competition (thin for the "deploy regression" angle)
- Generic broken-link and SEO crawlers: about 15 or more. None of the top ones advertises run-to-run diffs (new/fixed) or CI fail-on-regression.
- Website/uptime monitors: ryanclinton/website-change-monitor 12 u30 ($0.10/site, content changes, not breakage); ninhothedev/website-uptime-monitor 3 u30.
- Search "smoke test" returns no dedicated smoke-test Actor in the top 15. The closest is pnda/website-load-test, 4 u30.

## Comparable prices (FREE tier, per event)
| Actor | Event | Price |
|---|---|---|
| tidytools/seo-audit-crawler | page-audited | $0.005 |
| fascinating_lentil/website-health-seo-broken-link-auditor | page-audited | $0.005 |
| logiover/website-seo-audit-crawler | dataset item | $0.01 |
| smart-digital/complete-seo-audit-tool | PAGE_ANALYZED | $0.04 |
| khadinakbar/broken-link-checker | link-checked | $0.0005 (+$0.002 start) |
| automation-lab/bulk-url-status-checker | url-checked | $0.00085 (+$0.005 start) |
| ryanclinton/website-change-monitor | site-monitored | $0.10 |

**Recommendation: $0.002 per page scanned and $0.0003 per link verified.** That undercuts the per-page auditors ($0.005–$0.04) and the per-link checkers ($0.0005–$0.00085), while charging for both kinds of work. It also makes hourly scheduled runs cheap: about $0.19 per 50-page/300-link run. Cost side, as an **estimate**: a run takes seconds and needs little memory (plain fetch, no browser). On this box, 100 pages plus 400 links took about 8 s of wall time, so platform cost should be a small fraction of revenue. Check real compute units after the first cloud runs.

## Legal / ToS
- Users scan sites they own or are authorized to test (stated in the README and input description).
- robots.txt is respected by default. There is an SSRF guard, a self-identifying user agent, and default concurrency of 5.
- No third-party data is resold.
