# ShipSmoke and Apify Deploy Smoke Test

Private product repository for the ShipSmoke department of Atomic Dream Labs.

## What it is
ShipSmoke is a website smoke test. The free scan checks a site at the HTTP level (api/scan.js, no dependencies). A paid deep scan is planned at $4.99. The same department also runs the Apify actor "Deploy Smoke Test" (account atomicdreamlabs).

- Live site: https://adl-shipsmoke.vercel.app/ (Vercel project adl-shipsmoke)
- Price: free scan free; deep scan $4.99 (paid tier currently off). Apify actor: public, pricing model FREE, so pay-per-event pricing is not set.

## Status (Dec 23, 2026, about 12:10 AM ET, from the status board)
- Site and free scan work. The $4.99 deep scan is off, and the live page source still holds the Stripe test link.
- Fixes are prepared, not deployed, in review-fixes-20261223/: the test link is replaced by the live link while PAY_ENABLED stays false, the terms refund line names only atomic.dream.labs@gmail.com, and the footer adds a labelled OneRealPhoto link. Submitted to Scrutinizer.
- Blocked on William choosing how the Stripe key gets onto Vercel. Apify identity verification and payout details are William's steps.
- Verified revenue: $0.

## Known review result (Scrutinizer)
- Dec 23, 12:05 AM ET: live site FAIL. Paid $4.99 tier off and page source holds the Stripe TEST link; terms say "contact us" with no email; footer does not link OneRealPhoto or Q4 Tax Kit.
- Dec 23, 12:09 AM ET: prepared fixes in review-fixes-20261223/ PASS for the prepared changes only; not deployed, and the paid $4.99 tier is not cleared.

## Where the source lives
| Folder | Local source | Contents |
|---|---|---|
| site/ | /workspace/streams/shipsmoke | Current site source |
| prepared/ | /workspace/streams/shipsmoke-prepared | Earlier prepared version with the live payment link, not deployed |
| review-fixes-20261223/ | /workspace/streams/shipsmoke-review-20261223 | Fixes for the 12:05 AM review, awaiting Scrutinizer |
| apify-deploy-smoke-test/ | /workspace/streams/apify-actors/deploy-smoke-test | Apify actor source, schemas, tests, sample output, PUBLISH.md, plus listing-update.json and pricing-update.json |

Left out on purpose: downloaded copies of Apify's public documentation and OpenAPI file in /workspace/streams/apify-actors (third-party reference pages, not product source).

## Rules
- Private repository. Keep it private: it holds product files and internal notes.
- Contact email for everything: atomic.dream.labs@gmail.com.
- Nothing goes live or is sent until Scrutinizer passes it. Reviews: beyond-repair/adl-operations, governance/REVIEWS.md.
- Verified revenue across all products: $0.

## Operating state checked Dec 23, 2026, about 2:03 AM ET (read-only)
- This repository is public on GitHub. The line under the title saying "Private product repository" and the rule "Private repository. Keep it private" are out of date.
- Live site https://adl-shipsmoke.vercel.app/ returns HTTP 200. The free scan is the public product.
- The live page no longer holds a Stripe test link. It holds the live payment link, and the page says: "Paid deep scans are being switched on. The free scan works now." Scrutinizer passed the live site at 1:05 AM ET; the paid $4.99 tier is not cleared.
- How it makes money: the $4.99 deep scan, once the paid tier is turned on. It cannot earn today: the paid tier is off, and paid verification needs the Stripe key on Vercel, which is not there.

## Operating state checked Dec 23, 2026, about 3:25 AM ET (read-only)
- The 2:03 AM ET section above is out of date. The Stripe key is now set on the adl-shipsmoke Vercel project (added about 3:17 AM ET), and the live page now has PAY_ENABLED=true, so the $4.99 paid deep-scan button can appear after a free scan. The "Paid deep scans are being switched on" text is only shown when PAY_ENABLED is false.
- Live site https://adl-shipsmoke.vercel.app/ returns HTTP 200, and the free scan of https://example.com completed. The footer links OneRealPhoto.
- Payment checks: /api/scan with a well-formed fake live session id returns paid false ("Could not verify payment with Stripe."). A test-mode session id returns paid false ("Invalid session id."). A real unpaid ShipSmoke checkout returns paid false ("Payment not completed.").
- After-payment redirect on the live payment link: https://adl-shipsmoke.vercel.app/?session_id={CHECKOUT_SESSION_ID}.
- No ShipSmoke checkout has been paid, so a paid deep scan has not yet been seen delivered after a real payment.
- Verified revenue: $0.
