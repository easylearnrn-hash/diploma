# Analytics

`admin-analytics.html` shows real numbers only. There is no sample data.

| Number | Source |
|---|---|
| Visitors, pages, sources, countries, devices, contact clicks | The college's own counter: `js/site-visits.js` → Edge Function `site-analytics` → table `site_visits` |
| Applications, waiting list, students | Tables `applications` (`submission_date`), `registrations`, `students` |

## Rules of the counter

- No cookies, names or IP addresses. A visitor is a code made from the IP address, the browser and a random salt that is deleted the next
  day. A person is therefore counted once **per day**; over several days the same person counts again.
- The counter started on 25 December 2026 at 08:50 (`START` in `admin-analytics.html`). The page marks earlier days as not counted, never as zero.
- Not counted: admins, the demo student, robots, copies of the site (localhost, files).
- Countries come from the time zone of the device. Days are in Yerevan time. Visits are deleted after 25 months.
- To count a new page, add `<script src="js/site-visits.js" defer></script>` to its `<head>` and a readable name to `PAGE` in
  `admin-analytics.html`. Contact clicks (`tel:`, WhatsApp, `mailto:`) are found automatically.

## Google Analytics

`js/google-analytics.js` loads Google (`G-0DJ1793XW8`) only after the visitor accepts analytics cookies. Use this file on new pages; do not
paste Google's own snippet, which would send visits before the visitor has chosen. Google's numbers are lower for that reason and are only
visible at analytics.google.com.

## Setup and tests

```bash
supabase db query --linked -f supabase/site-analytics.sql
supabase functions deploy site-analytics --no-verify-jwt --project-ref eyhksbiceueoiamwnqpr
deno test --allow-net=jsr.io supabase/functions/site-analytics/handler.test.ts
```
