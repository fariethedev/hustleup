# HustleSpace: five-person acceptance tests

Prepared **21 December 2026**. **248 cases across 21 feature areas**, with a complete result sheet for each of five testers. These are instructions and proposed response-time targets; the cases have **not** been executed as a full suite.

Open [the Excel workbook](HustleSpace_5_Tester_Test_Pack.xlsx), start with **Start here**, fill **Run setup**, and use the five **T1–T5 results** tabs. The [CSV](HustleSpace_Test_Cases.csv) can be imported into another tracker. The [JSON](HustleSpace_Test_Cases.json) and generator preserve the cases for future updates.

## Five testers

| Tester | Lead responsibility | Partner role |
|---|---|---|
| T1 | Admin, trust/safety, staff workspace and invitations | Coordinates authorized admin actions and controlled fixtures |
| T2 | Seller, shops, appointments, events, jobs/news, payouts | Seller/manager/organizer for buyer scenarios |
| T3 | Buyer, checkout, documents, rentals/luggage, swaps | Invited employee; second side of transaction scenarios |
| T4 | Feed, communities, stories, messages, Bond, notifications | Invited employee; concurrent buyer/social partner |
| T5 | Accounts, settings, cross-device, accessibility and performance | Ordinary nonstaff account for denial tests |

Every tester receives every case. Filter **Assignment** for **Lead - run**, **Partner - coordinate**, and **Shared - run** first. All five run the shared smoke checks. Other rows are available for an authorized second pass; observing an admin action is not the same as independently passing it. If five independent executions of an admin-only case are required, provision five separate authorized accounts in staging and rotate roles; never share an admin password.

## How to measure processing speed

1. Record build, device, browser, network speed, latency and timezone before the run.
2. Follow the exact **Timer** start/end definition. Exclude human typing, payment entry and manual approval time.
3. Record five samples in seconds in each tester sheet. Use DevTools timing for requests and a screen recording/stopwatch for visible/cross-device completion.
4. **Speed result** calculates only after five numeric samples: at least four must be at or below target, and the maximum no more than twice target. Median and maximum are also calculated by Excel/Sheets. Formula caches are blank until a spreadsheet application recalculates.
5. Record cold launch, slow network and background-resume separately. Do not mix them into warm baseline samples.
6. Mark functional results independently: fast wrong output is still a failure. Never write measured values until someone performs the test.

Typical proposed targets: feedback 0.2 s, reads 2 s, usable pages/saves 3 s, staff poll visibility 12 s, direct-message visibility 10 s, document open/export 10 s, test-payment background confirmation 30 s, and email delivery 120 s. Each case carries its own applicable target. These are proposed acceptance budgets, not measured speed or contractual service levels.

For uploads, use the actual fixture size and network rate: transfer minimum = 8 × MB / Mbps seconds; allow a further 10 seconds processing. The default 20-second target assumes 10 MB and at least 10 Mbps upload. A 51 MB boundary fixture tests rejection, not a successful 20-second transfer.

## Run order and evidence

1. T1 sets up the isolated environment and controlled roles; all five complete shared smoke.
2. T2 creates the QA listings, shop, services and events; T1 approves publisher fixtures.
3. T3/T4 perform purchases, offers, messages and collaborative documents with T2.
4. T1 runs staff/admin scenarios with the named partners; T5 tests ordinary-account denial.
5. T5 coordinates native, browser, offline and five-user concurrency passes. Five people do not constitute a production capacity test.
6. Log failures in **Defects**, fix/retest against an identified build, then remove disposable QA content and revoke test invitations. Preserve financial audit records.

Use a staging/test payment and carrier environment for money movement, refunds, moderation and outage simulations. Live smoke must use controlled accounts/data. Email tests send only to the testers' controlled inboxes. No credentials, real customer files or personal card details belong in the workbook.

## Release decision

All P0 cases must pass on the target build with the required role coverage; all five shared smoke runs must pass. Any wrong money movement, unauthorized data access, lost data or unresolved storage/workspace regression blocks release. Blocked, Not implemented and Observed only do not count as Pass. A feature absent from the deployed build remains a named coverage gap rather than a silently skipped feature.

## Coverage and limits

The inventory comes from `frontend/src/App.jsx`, frontend page/component and API code, backend feature controllers, `mobile/app`, and `docs/LAUNCH_READINESS.md`. Release/main `ed32483` supplies staff/document functionality; local working-tree translations, privacy changes and digital-shop code are separately labelled in **Availability**. The native livestream screen contains mock chat, so it has a capability check, not an assumed production streaming pass. Provider-dependent features require configured test integrations.

| Feature area | Cases |
|---|---:|
| Shared smoke | 10 |
| Accounts and onboarding | 16 |
| Profile and settings | 12 |
| Discovery and search | 10 |
| Create and manage listings | 15 |
| Checkout and orders | 19 |
| Shops and appointments | 14 |
| Private documents | 12 |
| Events and tickets | 7 |
| Rentals and luggage | 6 |
| Swap and Top | 6 |
| Feed and communities | 15 |
| Stories | 6 |
| Messaging and notifications | 15 |
| Bond | 6 |
| Jobs and news | 11 |
| Plans and payouts | 8 |
| Staff workspace | 21 |
| Admin and trust | 15 |
| Mobile and resilience | 18 |
| Availability, sharing and dashboard | 6 |

This is a route/feature acceptance baseline, not a proof of every possible input, complete penetration testing or full load capacity. During the menu walk-through, add any newly exposed behavior to the same case format rather than marking it covered by assumption.
