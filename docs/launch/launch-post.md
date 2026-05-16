# Launch post — CIscope

## One-liner (X / HN title)
I built CIscope: it shows the exact dollars you're wasting on GitHub Actions —
flaky-retry burn, superseded runs, red-build spend — with copy-pasteable fixes.
Read-only, 2-minute install.

## Body (X thread / Show HN / newsletter)

Most teams have no idea why their GitHub Actions bill is what it is.

CIscope installs read-only (no code access), backfills your workflow history,
and tells you, per repo, in dollars:

- minutes burned on flaky jobs that only passed on retry
- runs that kept going after a newer commit superseded them
- spend on builds that ended red

Every finding comes with the exact fix to paste in (e.g. the `concurrency:`
block). It does not invent a single grand "savings" number — it shows each
real, conservative figure so you can trust it.

Pricing is simple: if it doesn't surface more waste than it costs, you don't
pay. Start with a free trial.

(Built solo. Honest about scope: it targets teams with private repos / larger
runners where Actions minutes are real money.)

→ <LANDING_URL>

## Notes for the user (not for posting)
- Replace <LANDING_URL> with the deployed URL.
- Lead with a real screenshot of YOUR dashboard once you have data.
- Best channels: your X following, Show HN, relevant dev Slacks/Discords,
  language-specific subreddits. Self-serve only — no DMs/sales.
- The ROI promise ("if it doesn't find more than it costs, don't pay") is
  honest and on-brand; keep it.
