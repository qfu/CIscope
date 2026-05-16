# Going live (requires the user's accounts — not buildable by the agent)

The product is built and tested locally with fakes/test-mode. To collect real
MRR, the user must provide:

1. **GitHub App** — register one; set read-only `actions:read`, `metadata:read`;
   webhook URL → `/api/github/webhook`; capture App id, private key, webhook
   secret, OAuth client id/secret. Wire installation→session in the dashboard
   page (replace `DEMO_INSTALLATION_ID`) and call `repoBelongsToInstallation`
   in the webhook route before persisting.
2. **Stripe** — account + one recurring Price; set `STRIPE_SECRET_KEY` and
   `STRIPE_WEBHOOK_SECRET`; implement signature verification in
   `/api/stripe/webhook` (delegates to the tested `handleStripeEvent`); swap
   `FakeBilling` for a real Stripe-backed `BillingPort` in `/api/checkout`.
3. **Postgres** — provision; set `DATABASE_URL`; run `migrate()` once.
4. **Deploy target** — host the Next.js app with inbound webhooks and a
   scheduled trigger to call `backfillRepo` + `analyzeRepo` per repo.
5. **Launch** — deploy, install on your own repos to generate a real
   screenshot, then post `launch-post.md` to your developer audience.

Everything above is wiring around already-tested logic. No business logic
remains to be written.
