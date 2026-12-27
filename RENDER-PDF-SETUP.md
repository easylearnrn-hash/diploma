# Cloud PDF rendering (Supabase Edge Function + Browserless)

PDF exports are rendered in the cloud, so nothing depends on `localhost:8001` or on
running `pdf-server.js` any more.

```
documents.html  ──►  js/pdf-render.js  ──►  Supabase Edge Function `render-pdf`  ──►  Browserless (cloud Chromium)
   (editing, live pagination and the page preview stay 100% in the browser and never call this)
```

* **Editing, live page cuts, undo, "Pages" and "Live" preview**: client side only, instant, no cost.
* **PDF button**: the print HTML is rendered by Browserless and the returned PDF is downloaded.
* **Word button**: built in the browser as a native, editable `.docx` (`js/word-export.js`). Nothing is sent anywhere; see *Word export* below.
* The Browserless token only exists as a Supabase secret. It is never sent to, or stored in, any page or script.

## One-time setup (run on your own computer, in this folder)

The Supabase CLI on the development machine used for this work is logged into a *different* project, so deploy with
your own account and the explicit project ref below.

```bash
supabase login                                   # your account that owns project eyhksbiceueoiamwnqpr

# 1. Secrets (the token is read from your Browserless dashboard: https://browserless.io/account/)
supabase secrets set BROWSERLESS_TOKEN=PASTE_TOKEN_HERE --project-ref eyhksbiceueoiamwnqpr
supabase secrets set BROWSERLESS_URL=https://production-ams.browserless.io --project-ref eyhksbiceueoiamwnqpr   # your Browserless region

# 2. Deploy
supabase functions deploy render-pdf --project-ref eyhksbiceueoiamwnqpr
```

| Secret | Required | Default | Meaning |
|---|---|---|---|
| `BROWSERLESS_TOKEN` | yes | – | Browserless API token |
| `BROWSERLESS_URL` | no | `https://production-ams.browserless.io` | Browserless region endpoint (`production-sfo`, `production-lon`, `production-ams`) |
| `SITE_ORIGIN` | no | `https://www.acnhs.am` | Base address for images and other files while rendering |
| `ALLOWED_ORIGINS` | no | site + `acnhs.am` + localhost + `null` (file://) | Comma list of origins allowed to call the function. Set it to only `https://www.acnhs.am,https://acnhs.am` once testing is done |
| `RENDER_RATE_PER_MINUTE` | no | `20` | Per-admin limit |

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided by Supabase automatically (used only to check the admin).

## Test it before merging

1. Open `documents.html` locally (`python3 start-server.py`, or the file directly).
2. In the browser console force cloud-only (no silent local fallback):
   `localStorage.setItem('acnhs-render-backend', 'cloud')`
3. Press **PDF**. Compare with a PDF made the old way
   (`localStorage.setItem('acnhs-render-backend', 'local')` + `node pdf-server.js`): page count, text and layout should match.
4. Check logs if something fails: `supabase functions logs render-pdf --project-ref eyhksbiceueoiamwnqpr`

Error messages are shown in the page: *not set up yet* (secret/function missing), *sign in again* (admin session),
*busy / too many requests* (throttle), *took too long*.

## Security notes

* Only an **active admin** can render: the page sends the logged-in admin's id (`x-admin-id`), and the function checks it
  against `admin_users` (status `active`) with the service role. Other origins are refused (CORS + Origin check).
* The document must be plain print HTML: `<script>`, `<iframe>`, `<object>`, `<embed>`, `<form>`, inline `on…=` handlers and
  `javascript:` URLs are rejected, and Browserless is told to block every network request except your own site, `data:` and `about:`.
* Size cap 8 MB, 110 s time limit, per-admin rate limit.
* **Known weakness (pre-existing, not new):** the admin login is a custom `admin_users` table, not Supabase Auth, and that
  table is readable with the public anon key (the login page reads `password_hash` from it). The admin-id check is therefore a
  barrier against random abuse, not strong authentication. Moving admin login to Supabase Auth would let the function verify a
  real signed-in user.

## Verified against the real Browserless

Tested on `production-sfo` with a 4-page Armenian/English document: same page count and identical text on every page as the old local
export; Pages preview and PDF work. Known, harmless differences from a local Playwright export:
the cloud Chromium is newer (page height differs by about 1 pt), and the footer's Latin text uses Liberation Sans, the metric-compatible
stand-in for Arial on Linux. The Armenian page label «Էջ» in the footer is drawn as vector outlines of Noto Sans Armenian so it never
depends on font loading.

## Cost and behaviour to know

* Only the PDF button uses a Browserless render (the browser time counts against your plan). The Word button costs nothing.
* The live page cuts inside the editors are measured by the browser you are using; the PDF is always made by the same cloud
  Chromium, so exports look identical on every device.
* The print fonts travel inside the request (`js/print-fonts.js`, loaded only when a document is exported or previewed), so a PDF looks the
  same even when the website is unreachable. After adding or changing a font in `assets/fonts/fonts.css`, run `python3 scripts/build_print_fonts.py`.

## How pages are divided

All document types use the same code in `documents.html`, so a new template needs nothing extra if it is built from the same classes
(`.doc-letter`, `.doc-section`, `.doc-list`, `.doc-sig-wrapper` / `.doc-signature-section`) and goes through `setDocContent()`.

* `buildPrintHtml()` holds the page style: margins, repeated space at the top and bottom, and the "keep together" rules.
* `prepareForPages()` measures the content in a hidden frame and marks what CSS alone cannot know: short paragraphs and clauses that stay whole,
  tables that are too wide, and the closing text that travels with the signature (`.sig-group`).
* `buildExportHtml()` produces the print file used by the PDF button.
* `showPages()` draws the Pages preview from the same measured layout, in a frame that has the print stylesheet and the print fonts.
  Its footer copies `buildFooterTemplate()` in `supabase/functions/render-pdf/handler.ts`: change both together.
* The text area is exactly 210 mm wide in both, and font sizes go through `printSize()`, so lines break at the same word everywhere.
* `settlePages()` applies the same rules to the preview and the live page cuts in Safari, whose own column layout ignores some of them. It never changes an export.

## Word export

`js/word-export.js` turns the same laid-out content into Office Open XML. It reads computed styles and positions, never document types, so a new
template built from the same classes is exported without any change there.

* Word divides the pages itself, by paragraph properties (keep with next, keep lines together, widow control, repeated table header rows,
  rows that are not divided), which come from the same break rules as the PDF. Edits in Word therefore repaginate the document.
* The letterhead is the header of the first page; page frame, security lines and watermark are drawings in the header of every page;
  the footer has real `PAGE` and `NUMPAGES` fields and repeats the text of `buildFooterTemplate()` (change it there, in `showPages()` and in `footerXml()` together).
* The print fonts are embedded. Word for Mac ignores an embedded bold face when the regular one is embedded too, so bold text uses a family of
  its own ("Noto Serif Armenian Bold").
* The file uses the Word 2010 layout rules (`compatibilityMode` 14, shown as "Compatibility Mode" in the title bar). The newer rules squeeze the
  spaces of justified lines and would break lines differently from the preview.
* The constants in `dropIn()`, `rowPadding()` and `fitBottom()` were measured in Word for Mac 16. After changing them, print an exported file from
  Word and compare it with the preview, page by page.

## Local development without the cloud

`pdf-server.js` still works. On a developer machine (file:// or localhost) the page falls back to it automatically when the
cloud function is missing or unreachable. On the live site there is **no** fallback.
`localStorage.setItem('acnhs-render-backend', 'cloud' | 'local' | 'auto')` selects the behaviour (default `auto`).

## Going back (revert)

Nothing on `main` was changed by this work. The code lives on branch `cloud-rendering`; the last good state before it is the tag `pre-cloud-rendering`.

```bash
git checkout main                        # back to the old behaviour (local pdf-server.js); main is untouched until you merge
# If it was already merged into main and you want it out again, undo the merge without rewriting history:
git revert -m 1 <merge-commit-sha>
# (or inspect the old state any time:  git checkout pre-cloud-rendering)
supabase functions delete render-pdf --project-ref eyhksbiceueoiamwnqpr    # remove the function
supabase secrets unset BROWSERLESS_TOKEN --project-ref eyhksbiceueoiamwnqpr
```
