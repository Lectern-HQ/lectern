# 8. Pricing

Status: accepted, 2026-10-13. The prices and plans below were changed on 2026-11-08 (#317, see the updates under Consequences); today's are in `app/shared/plans.json`.

## Context

Lectern is a paid app with no server costs. Students mostly need it before exams.

## Decision

- Paid app with a free trial: the first 3 lectures are free, counted on the computer.
- CHF 10 per month, CHF 30 per year, CHF 100 lifetime, with EUR prices shown too.
- Sold through a merchant of record (payment, VAT and licence keys handled by them; provider still to choose).
- Monthly and yearly plans check the licence online with an offline grace period; lifetime uses an offline signed key. Only the licence key is ever sent.

## Consequences

- The licence check is the one network call besides downloads and updates, and must be listed in the privacy page.
- Update, 2026-11-06 (#295): a key works on up to 3 Macs. Entering a key activates it once online (the licence id and a random machine id, never the key), and removing it frees the Mac; renewing sends the licence id only. The privacy page lists both.
- Update, 2026-11-08 (#300): Your Macs in Settings, Licence lists the key's Macs and frees another one (3 frees a year, shared with the website's Your Macs page). Like that page, it sends the saved key itself, which proves the purchase; the service keeps nothing of it. This is the only place the app sends the key.
- Many students may buy one month per semester; the yearly price is the real offer. A semester pass may fit better: test with real buyers.
- Update, 2026-11-08 (#317): the prices are now Monthly EUR 10 a month, Semester EUR 50 every 6 months and Yearly EUR 90 a year (EUR 7.50 a month, saving EUR 30 against a year of Monthly). Semester is new and renews like the others: its key ends with the same grace days and the app renews it through the licence service. Lifetime was dropped before any sale (no live purchase was ever completed), so no Lifetime key exists, and the app no longer reads one: every key has an end date and renews.
- Reliability (the anti-loop settings, break skipping) is never kept behind the paywall.
