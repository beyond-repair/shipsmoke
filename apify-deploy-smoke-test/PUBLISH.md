# How to publish: Deploy Smoke Test (Apify Store)

Account: username **atomicdreamlabs**, email kq6b604m@mail.grokbot.com. Nothing has been pushed yet: there's no API token on this box.

## 0. Prerequisites (one time)
- An Apify API token: Console → Settings → API & Integrations → Personal API tokens → copy. Never commit it.
- The apify CLI is already installed on this box (`/home/box/.local/bin/apify`, v1.15.0).

## 1. Log in and push
```bash
cd /workspace/streams/apify-actors/deploy-smoke-test
apify login --token <APIFY_TOKEN>     # or: APIFY_TOKEN=... apify login
apify validate-schema                  # input and dataset schemas validated OK on Dec 12, 2026
apify push                             # creates atomicdreamlabs/deploy-smoke-test and builds the Docker image (apify/actor-node:22)
```
After the build finishes, run it once in Console with the prefilled input (https://crawlee.dev). Check that the Issues table view and the OUTPUT record look right. Docker was not built locally; the first cloud build is the real test of the Dockerfile.

## 2. Monetization (Console → My Actors → deploy-smoke-test → Publication → Monetization)
- Pricing model: **Pay per event**.
- Events (the names must match the code exactly):
  - `page-scanned`: title "Page scanned", price **$0.002**, description "Charged for each HTML page crawled and analyzed." Mark it as the primary event.
  - `link-verified`: title "Link verified", price **$0.0003**, description "Charged for each link, script, stylesheet or image verified with an HTTP request."
  - Keep Apify's default synthetic `apify-actor-start` event at $0.00005.
- Minimum "max cost per run" (`minimalMaxTotalChargeUsd`): **$0.05**.
- Optional later: tiered (Bronze/Silver/Gold) discounts like the competitors use.
- Note: Apify applies price changes for existing users only after notice (the PPE docs mention a 14-day delay for some changes). Set the price right at launch.

## 3. Make it public (Publication tab)
- Title: "Deploy Smoke Test & Broken Link Regression Diff"
- Categories: **Developer tools** (primary), **SEO tools**, **Automation**
- SEO title: "Broken Link Checker & Post-Deploy Smoke Test with Regression Diff"
- SEO description: "Crawl your site after each deploy. Only NEW broken links, 404s, missing assets, accidental noindex and staging canonicals. Pay per page."
- Icon: optional (none made yet).
- README: comes from README.md.
- Click **Publish to Store**. Check it with `GET https://api.apify.com/v2/acts/atomicdreamlabs~deploy-smoke-test` and look for `isPublic: true`.

## 4. Payouts (what Console will ask for)
From https://docs.apify.com/platform/actors/publishing/monetize/monthly-payouts (fetched Dec 12, 2026):
- **Billing details and payment method**: Publication tab → Monetization, or Development → Insights → Payouts → Billing details.
  - Choose **bank transfer**, to William's Cash App business account routing/account numbers. Do **not** choose PayPal.
- **Identity verification (KYC)**: Development → Insights → Payouts → Verify identity.
  - As a company: the official company name (Atomic Dream Labs, Texas), the business ID or registration number, and the name of the person doing the verification.
  - As an individual: legal full name and a photo of a government ID.
  - **William has to do this step himself.** Unverified earnings roll over to the next month.
- Expect US tax details (W-9 or similar) as part of billing. I didn't see the exact form in the docs; confirm it in Console.
- Timing: invoices are generated on the **11th of each month** for the previous month. Developers get **80%** of revenue minus platform usage costs for PPE Actors. A $100 minimum before payout is reported in https://use-apify.com/docs/apify-for-developers/monetize-actors (third-party docs; confirm in Console).

## 5. Testing notes
- Local run: `apify run` with storage/key_value_stores/default/INPUT.json.
- **On this box**, the sandbox DNS resolves every host to 198.18.x.x, which the Actor's SSRF guard blocks on purpose. Set `ALLOW_PRIVATE_HOSTS=1` for local runs here. The flag is ignored on the Apify platform (`APIFY_IS_AT_HOME`).
- Regression fixture: `node test/fixture-server.mjs v1 8765`, run, then restart with `v2` and run again. Expected result: 4 new high issues, 1 new medium issue, and a FAILED run status with `failRunOn: "newHigh"`.
