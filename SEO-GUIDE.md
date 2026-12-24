# SEO Guide

Titles, descriptions, social tags, JSON-LD, profile links and `sitemap.xml` are generated. Do not edit them by hand.

| Edit this | It controls |
|---|---|
| `seo/site.json` | College data and every indexable page (title, description, page type) |
| `seo/people.json` | Every leader, faculty and staff profile |
| `js/curriculum-data.js` | Courses, credits and hours (catalog, programs page, Course markup) |

After any change to a public page or to these files:

```bash
python3 scripts/build_seo.py          # rebuild
python3 scripts/build_seo.py --check  # verify only; GitHub runs this on every push
```

## Add a faculty or staff member

1. Put the portrait in `assets/images/` (at least 720 px wide).
2. Copy an entry in `seo/people.json` and fill it in. With `"generated": true` (see `avadis-janiashyan`) the whole page is created
   from `seo/profile-template.html` using `bio` (HTML paragraphs) and `facts`. Without it, the page must already exist and contain
   the `SEO-BLOCK-v2` markers and `</div><!-- /.pres-container -->`.
3. Add a card linking to the page in the matching section of `staff.html`.
4. Run `python3 scripts/build_seo.py --images` (needs Pillow). It creates the web portraits and the social card.

Only enter facts the person has confirmed. `sameAs` is for profiles that are certainly theirs (ORCID, LinkedIn); `references` is for
other sites that describe them; `works` needs a DOI or URL and the complete author list.

## Add a page

- **Public:** copy `international-students.html`, keep the `SEO-BLOCK-v2` markers, add an entry to `seo/site.json`, link to it, rebuild.
- **Private or internal:** add `<meta name="robots" content="noindex, nofollow">`. The check fails if a page has neither.
  Do not block such pages in `robots.txt`: search engines must be able to read the tag.

## Favicon

`python3 scripts/build_favicons.py` makes all icon files from `assets/Logo REAL ACNHS.png`. The icon tags are defined once, in `ICONS` in
`scripts/build_seo.py`, and the check rejects pages with other icon tags. Do not add an SVG icon (Google does not support it) or a small icon
as the first choice: Google may then keep a low-resolution copy. `assets/acnhs-seal.png` is the website logo, not a favicon.

## Rules

- Do not write "accredited" or "licensed" in metadata unless a document issued to ACNHS supports it.
- Keep page URLs. If one must change, leave a redirect page at the old address.
- `verify.html` is a copy of `verify-transcript.html`; the build updates it.
- `scripts/indexnow.py` runs after each deployment and tells Bing which pages changed.
