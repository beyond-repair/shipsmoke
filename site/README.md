# ShipSmoke
Live: https://adl-shipsmoke.vercel.app/ (Vercel project adl-shipsmoke, prj_E2vqsViPAGkuJbDlz9kJyLzz9NAO, deployment dpl_6jVBXGgv7VGuyo4eyKrZhixiQtcS, Dec 12 2026).
Free HTTP-level smoke test (api/scan.js, no deps). Paid $4.99 deep scan, unlocked only when the Stripe Checkout Session is verified server-side.
Stripe TEST: prod_VnMj2bm9MCcZYn / price_1UllzvCdFPgzgF21hwfn2xAw / plink_1UllzxCdFPgzgF21AuwAaG7V (https://buy.stripe.com/test_14A14m9pde0wegc13v18c00).
To go live: recreate price + payment link in live mode (redirect https://adl-shipsmoke.vercel.app/?session_id={CHECKOUT_SESSION_ID}); set Vercel env STRIPE_SECRET_KEY (restricted key: Checkout Sessions read) and SHIPSMOKE_PAYMENT_LINK_ID; set PAY_URL + PAY_ENABLED=true in public/index.html; redeploy. Never commit keys.
Deploy: Vercel connector createDeployment with files from this folder (public/ is the output dir, framework null).

Stripe LIVE (acct_1UljyyCzHqSTSNMv, charges_enabled and payouts_enabled true as of Dec 12 2026): prod_VnMj2bm9MCcZYn / price_1Uln4BCzHqSTSNMviobEseoJ ($4.99) / plink_1Uln4BCzHqSTSNMvGEzj8QEK (https://buy.stripe.com/cNi6oG35e80reB6bOY8IU00), redirect https://adl-shipsmoke.vercel.app/?session_id={CHECKOUT_SESSION_ID}.
STATUS: live link is in public/index.html but PAY_ENABLED is still false and NOT deployed. Still needed on Vercel (Production): STRIPE_SECRET_KEY = live restricted key (Checkout Sessions: Read only), SHIPSMOKE_PAYMENT_LINK_ID = plink_1Uln4BCzHqSTSNMvGEzj8QEK. Then set PAY_ENABLED=true, redeploy, verify.
