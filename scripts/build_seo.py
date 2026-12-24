#!/usr/bin/env python3
"""ACNHS SEO generator (Python standard library only).

Single source of truth:
  seo/site.json    organization, indexable pages, titles and descriptions
  seo/people.json  every leader, faculty and staff member with a public profile
  js/curriculum-data.js  courses, credits and hours

Usage:
  python3 scripts/build_seo.py            write metadata, JSON-LD, profile sections and sitemap.xml
  python3 scripts/build_seo.py --images   first create portrait variants and social cards (needs Pillow)
  python3 scripts/build_seo.py --check    change nothing; exit 1 if anything is stale or invalid

See SEO-GUIDE.md for how to add a faculty member or a page.
"""
import hashlib
import html
import json
import os
import re
import shutil
import subprocess
import sys
from datetime import date
from html.parser import HTMLParser
from urllib.parse import quote, unquote, urljoin, urlsplit

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)

SITE = json.load(open('seo/site.json', encoding='utf-8'))
PEOPLE = json.load(open('seo/people.json', encoding='utf-8'))
IMAGES_FILE = 'seo/images.json'
LASTMOD_FILE = 'seo/lastmod.json'
ORIGIN = SITE['origin']
ORG = SITE['organization']
ORG_ID = ORIGIN + '/#organization'
SITE_ID = ORIGIN + '/#website'
ORG_TYPE = ['CollegeOrUniversity', 'EducationalOrganization']

# The only icon tags allowed on any page. No SVG (Google does not support it) and nothing smaller than needed:
# one large PNG for Google and high-density screens, 32 px for browser tabs. Files come from scripts/build_favicons.py.
ICONS = [('icon', ' type="image/png" sizes="192x192"', 'assets/favicon-192.png'),
         ('icon', ' type="image/png" sizes="32x32"', 'assets/favicon-32.png'),
         ('apple-touch-icon', ' sizes="180x180"', 'apple-touch-icon.png'),
         ('manifest', '', 'site.webmanifest')]
ICON_TAG = re.compile(r'<link\b[^>]*\brel="(?:icon|shortcut icon|apple-touch-icon(?:-precomposed)?|mask-icon|manifest)"[^>]*>', re.I)


def icon_tags(file):
    base = '/' if file == '404.html' else '../' * file.count('/')
    return ['<link rel="%s"%s href="%s%s">' % (rel, attrs, base, path) for rel, attrs, path in ICONS]


# Statements the college has withdrawn because they are not true. An old file copy once brought them back.
FALSE_CLAIMS = re.compile(r'Structurally, yes|accredited B\.?S\.?N|\bis accredited by the Ministry|\(ACNHS\),? (?:is )?(?:an )?accredited|engineered to satisfy', re.I)


BLOCK = re.compile(r'<!-- SEO-BLOCK-v2 -->.*?<!-- /SEO-BLOCK-v2 -->', re.S)
RELATED = re.compile(r'[ \t]*<!-- PROFILE-RELATED -->.*?<!-- /PROFILE-RELATED -->\n*', re.S)
PAGE_IMAGES = {
    'home': ('assets/images/og/acnhs.jpg', 'Armenian College of Nursing & Health Sciences (ACNHS), Yerevan, Armenia'),
    'staff': ('assets/images/og-staff.jpg', 'Armenian College of Nursing & Health Sciences — Leadership, Faculty & Staff'),
}


def esc(s):
    return html.escape(str(s), quote=True)


def read(path):
    with open(path, encoding='utf-8', newline='') as f:
        return f.read()


def url_of(file, fragment=''):
    base = ORIGIN + '/' if file == 'index.html' else ORIGIN + '/' + quote(file)
    return base + ('#' + fragment if fragment else '')


def person_id(p):
    return url_of(p['page'], 'person')


def clean(d):
    return {k: v for k, v in d.items() if v not in (None, '', [], {})}


# ── Curriculum (parsed from js/curriculum-data.js so numbers are never typed twice) ──────────

def load_programs():
    js = read('js/curriculum-data.js')
    programs = []
    for m in re.finditer(r"id: '(\w+)', short: '(\w+)', name: '([^']+)', years: (\d+),(.*?)\n    \}", js, re.S):
        courses, semester = [], None
        for t in re.finditer(r"\{ n: (\d+), courses|c\('([^']+)', '([^']+)', (null|\d+), (null|\{[^}]*\})(?:, \{([^}]*)\})?\)", m[5]):
            if t[1]:
                semester = int(t[1])
                continue
            hours = {k: int(v) for k, v in re.findall(r'(\w+): (\d+)', t[5] or '')}
            into = re.search(r"integratedInto: '([^']+)'", t[6] or '')
            courses.append({'code': t[2], 'title': t[3], 'credits': None if t[4] == 'null' else int(t[4]),
                            'hours': hours, 'semester': semester, 'into': into[1] if into else None})
        programs.append({'id': m[1], 'short': m[2], 'name': m[3], 'years': int(m[4]), 'courses': courses,
                         'credits': sum(c['credits'] or 0 for c in courses),
                         'clinical': sum(c['hours'].get('clinical', 0) for c in courses)})
    if [p['id'] for p in programs] != ['bsn', 'asn'] or not all(p['courses'] for p in programs):
        sys.exit('Could not parse js/curriculum-data.js — its format changed; update load_programs().')
    return programs


PROGRAMS = load_programs()
HOUR_LABELS = [('theory', 'theory'), ('sciLab', 'science laboratory'), ('skillsLab', 'skills laboratory'), ('clinical', 'clinical')]


def hours_text(c):
    if c['into']:
        return 'integrated within ' + c['into']
    return ', '.join('%d %s hours' % (c['hours'][k], label) for k, label in HOUR_LABELS if c['hours'].get(k))


def course_anchor(code):
    return code.lower().replace(' ', '-')


def all_courses():
    seen, out = {}, []
    for p in PROGRAMS:
        for c in p['courses']:
            if c['code'] not in seen:
                seen[c['code']] = {'code': c['code'], 'title': c['title'], 'in': {}}
                out.append(seen[c['code']])
            seen[c['code']]['in'][p['id']] = c
    return out


# ── JSON-LD ────────────────────────────────────────────────────────────────────────────────

def org_node(full):
    n = {'@type': ORG_TYPE, '@id': ORG_ID, 'name': ORG['name'], 'alternateName': ORG['alternateName'], 'url': ORIGIN + '/',
         'logo': {'@type': 'ImageObject', '@id': ORIGIN + '/#logo', 'url': ORIGIN + '/assets/acnhs-seal.png', 'width': 640, 'height': 640}}
    if full:
        n.update({
            'description': ORG['description'], 'image': ORIGIN + '/' + PAGE_IMAGES['home'][0],
            'email': ORG['email'], 'telephone': ORG['telephone'],
            'address': dict({'@type': 'PostalAddress'}, **ORG['address']),
            'contactPoint': [dict({'@type': 'ContactPoint'}, **c) for c in ORG['contactPoints']],
            'employee': [{'@type': 'Person', '@id': person_id(p), 'name': p['name'], 'url': url_of(p['page'])} for p in PEOPLE],
        })
        if ORG.get('sameAs'):
            n['sameAs'] = ORG['sameAs']
    return n


def website_node():
    return {'@type': 'WebSite', '@id': SITE_ID, 'url': ORIGIN + '/', 'name': ORG['name'], 'alternateName': 'ACNHS',
            'inLanguage': 'en', 'publisher': {'@id': ORG_ID}}


def breadcrumb_node(file, crumbs):
    return {'@type': 'BreadcrumbList', '@id': url_of(file, 'breadcrumb'),
            'itemListElement': [{'@type': 'ListItem', 'position': i + 1, 'name': n, 'item': url_of(f)} for i, (n, f) in enumerate(crumbs)]}


def work_url(w):
    return 'https://doi.org/' + quote(w['doi'], safe='/().-_') if w.get('doi') else w['url']


def person_node(p, images):
    im = images[p['slug']]
    photo = ORIGIN + '/' + im['jpg']
    return clean({
        '@type': 'Person', '@id': person_id(p), 'name': p['name'],
        'givenName': p.get('givenName'), 'additionalName': p.get('additionalName'), 'familyName': p.get('familyName'),
        'alternateName': ([p['nameHy']] if p.get('nameHy') else []) + p.get('alternateNames', []),
        'honorificPrefix': p.get('honorificPrefix'), 'honorificSuffix': p.get('honorificSuffix'),
        'jobTitle': p['jobTitle'] if len(p['jobTitle']) > 1 else p['jobTitle'][0],
        'description': p['description'], 'url': url_of(p['page']),
        'image': {'@type': 'ImageObject', '@id': url_of(p['page'], 'photo'), 'url': photo, 'contentUrl': photo,
                  'width': im['width'], 'height': im['height'], 'caption': '%s — %s, ACNHS' % (p['displayName'], p['shortRole'])},
        'email': p.get('email'), 'worksFor': {'@id': ORG_ID},
        'affiliation': [clean({'@type': 'Organization', 'name': a['name'], 'url': a.get('url')}) for a in p.get('affiliations', [])],
        'alumniOf': [clean({'@type': 'EducationalOrganization', 'name': a['name'], 'url': a.get('url')}) for a in p.get('alumniOf', [])],
        'award': p.get('awards'), 'knowsAbout': p.get('knowsAbout'), 'knowsLanguage': p.get('languages'),
        'sameAs': [s['url'] for s in p.get('sameAs', [])],
        'subjectOf': [{'@type': 'WebPage', 'name': r['name'], 'url': r['url']} for r in p.get('references', [])],
    })


def work_nodes(p):
    """Publications with their complete author list; ACNHS authors point to their profile."""
    by_name = {n: q for q in PEOPLE for n in [q['name']] + q.get('alternateNames', [])}
    out, colleagues = [], []
    for w in p.get('works', []):
        authors = []
        for name in w['authors']:
            q = by_name.get(name)
            authors.append({'@id': person_id(q)} if q else {'@type': 'Person', 'name': name})
            if q and q is not p and q not in colleagues:
                colleagues.append(q)
        out.append({'@type': 'ScholarlyArticle', '@id': work_url(w), 'name': w['title'], 'headline': w['title'][:110], 'url': work_url(w),
                    'datePublished': str(w['year']), 'isPartOf': {'@type': 'Periodical', 'name': w['journal']}, 'author': authors})
    return out + [{'@type': 'Person', '@id': person_id(q), 'name': q['name'], 'url': url_of(q['page'])} for q in colleagues]


def program_nodes():
    home = 'nursing-programs.html'
    out = []
    for p in PROGRAMS:
        out.append({
            '@type': 'EducationalOccupationalProgram', '@id': url_of(home, p['id']), 'name': '%s (%s)' % (p['name'], p['short']),
            'url': url_of(home, p['id']), 'provider': {'@id': ORG_ID}, 'timeToComplete': 'P%dY' % p['years'],
            'educationalCredentialAwarded': '%s (%s)' % (p['name'], p['short']), 'educationalProgramMode': 'blended',
            'hasCourse': [{'@id': url_of(home, course_anchor(c['code']))} for c in p['courses'] if c['code'] != 'GEN ED'],
        })
    for c in all_courses():
        if c['code'] == 'GEN ED':
            continue
        first = next(iter(c['in'].values()))
        parts = ['%s in the ACNHS %s nursing program%s' % (c['title'], ' and '.join(p['short'] for p in PROGRAMS if p['id'] in c['in']),
                                                         's' if len(c['in']) > 1 else '')]
        if first['credits']:
            parts.append('%d credits' % first['credits'])
        if hours_text(first):
            parts.append(hours_text(first))
        out.append(clean({'@type': 'Course', '@id': url_of(home, course_anchor(c['code'])), 'courseCode': c['code'], 'name': c['title'],
                          'description': '; '.join(parts) + '.', 'url': url_of(home, course_anchor(c['code'])),
                          'numberOfCredits': first['credits'], 'provider': {'@id': ORG_ID}, 'inLanguage': 'en'}))
    return out


def text_of(fragment):
    fragment = re.sub(r'<(script|style|svg)\b.*?</\1>', '', fragment, flags=re.S)
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', fragment))).replace(' .', '.').replace(' ,', ',').strip()


def faq_node(file, src, skip):
    """FAQPage built from the questions that are visible on the page."""
    items = []
    if file == 'index.html':
        for b in re.findall(r'class="faq-item".*?</button>', src, re.S):
            q, a = re.search(r'<h3>(.*?)</h3>', b, re.S), re.search(r'class="faq-answer">(.*)', b, re.S)
            if q and a:
                items.append((text_of(q[1]), text_of(re.sub(r'<div class="faq-resources".*', '', a[1], flags=re.S).replace('</button>', ''))))
    else:
        items = [(text_of(q), text_of(a)) for q, a in re.findall(r'<h3 class="faq-q">(.*?)</h3>\s*<div class="faq-a">(.*?)</div>', src, re.S)]
    items = [(q, a) for q, a in items if not (skip and re.search(skip, a, re.I))]
    if not items:
        sys.exit('No FAQ entries found in ' + file)
    return {'@type': 'FAQPage', '@id': url_of(file, 'faq'), 'isPartOf': {'@id': url_of(file, 'webpage')},
            'mainEntity': [{'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': a}} for q, a in items]}


def page_graph(page, src, images, modified):
    f = page['file']
    crumbs = [('Home', 'index.html')]
    if page.get('parent'):
        parent = next(p for p in SITE['pages'] if p['file'] == page['parent'])
        crumbs.append((parent['breadcrumb'], parent['file']))
    if f != 'index.html':
        crumbs.append((page['breadcrumb'], f))
    web = {'@type': page['type'], '@id': url_of(f, 'webpage'), 'url': url_of(f), 'name': page['title'], 'description': page['description'],
           'inLanguage': 'en', 'isPartOf': {'@id': SITE_ID}, 'about': {'@id': ORG_ID}, 'dateModified': modified,
           'primaryImageOfPage': {'@type': 'ImageObject', 'url': ORIGIN + '/' + PAGE_IMAGES[page['image']][0], 'width': 1200, 'height': 630}}
    graph = [org_node(page.get('fullOrganization')), website_node(), web]
    if len(crumbs) > 1:
        web['breadcrumb'] = {'@id': url_of(f, 'breadcrumb')}
        graph.append(breadcrumb_node(f, crumbs))
    if page['type'] in ('AboutPage', 'ContactPage') or f == 'index.html':
        web['mainEntity'] = {'@id': ORG_ID}
    if page.get('directory'):
        web['mainEntity'] = {'@id': url_of(f, 'directory')}
        graph.append({'@type': 'ItemList', '@id': url_of(f, 'directory'), 'name': 'ACNHS Leadership, Faculty & Staff', 'numberOfItems': len(PEOPLE),
                      'itemListElement': [{'@type': 'ListItem', 'position': i + 1, 'item': {
                          '@type': 'Person', '@id': person_id(p), 'name': p['name'], 'jobTitle': p['jobTitle'] if len(p['jobTitle']) > 1 else p['jobTitle'][0],
                          'image': ORIGIN + '/' + images[p['slug']]['jpg'], 'url': url_of(p['page']), 'worksFor': {'@id': ORG_ID}}} for i, p in enumerate(PEOPLE)]})
    if page.get('programs'):
        graph += program_nodes()
        web['mentions'] = [{'@id': url_of('nursing-programs.html', p['id'])} for p in PROGRAMS]
    if page.get('faq') or page.get('faqSkip'):
        graph.append(faq_node(f, src, page.get('faqSkip')))
        web['hasPart'] = {'@id': url_of(f, 'faq')}
    return graph


def person_graph(p, images, modified):
    f = p['page']
    im = images[p['slug']]
    return [org_node(False), website_node(),
            {'@type': 'ProfilePage', '@id': url_of(f, 'webpage'), 'url': url_of(f), 'name': p['title'], 'description': p['metaDescription'],
             'inLanguage': 'en', 'isPartOf': {'@id': SITE_ID}, 'breadcrumb': {'@id': url_of(f, 'breadcrumb')}, 'dateModified': modified,
             'mainEntity': {'@id': person_id(p)}, 'primaryImageOfPage': {'@id': url_of(f, 'photo')}},
            breadcrumb_node(f, [('Home', 'index.html'), ('Faculty & Staff', 'staff.html'), (p['displayName'], f)]),
            person_node(p, images)] + work_nodes(p)


# ── HTML output ────────────────────────────────────────────────────────────────────────────

def head_block(file, title, desc, image, image_alt, graph, icons, person=None):
    u = url_of(file)
    img = ORIGIN + '/' + quote(image)
    tags = [
        '<meta name="description" content="%s">' % esc(desc),
        '<meta name="robots" content="%s">' % SITE['staticMetaRobots'],
        '<link rel="canonical" href="%s">' % u,
        '<!-- Open Graph -->',
        '<meta property="og:type" content="%s">' % ('profile' if person else 'website'),
        '<meta property="og:site_name" content="%s">' % esc(ORG['name']),
        '<meta property="og:locale" content="en_US">',
        '<meta property="og:title" content="%s">' % esc(title),
        '<meta property="og:description" content="%s">' % esc(desc),
        '<meta property="og:url" content="%s">' % u,
        '<meta property="og:image" content="%s">' % img,
        '<meta property="og:image:type" content="image/jpeg">',
        '<meta property="og:image:width" content="1200">',
        '<meta property="og:image:height" content="630">',
        '<meta property="og:image:alt" content="%s">' % esc(image_alt),
    ]
    if person:
        tags += ['<meta property="profile:first_name" content="%s">' % esc(person['givenName']),
                 '<meta property="profile:last_name" content="%s">' % esc(person['familyName'])]
    tags += [
        '<!-- Twitter Card -->',
        '<meta name="twitter:card" content="summary_large_image">',
        '<meta name="twitter:title" content="%s">' % esc(title),
        '<meta name="twitter:description" content="%s">' % esc(desc),
        '<meta name="twitter:image" content="%s">' % img,
        '<meta name="twitter:image:alt" content="%s">' % esc(image_alt),
    ]
    tags += ['<!-- Favicon -->'] + icons if icons else []
    ld = json.dumps({'@context': 'https://schema.org', '@graph': graph}, ensure_ascii=False, indent=1).replace('</', '<\\/')
    return ('<!-- SEO-BLOCK-v2 -->\n<!-- Generated by scripts/build_seo.py from seo/*.json — do not edit by hand -->\n  '
            + '\n  '.join(tags) + '\n  <script type="application/ld+json">\n' + ld + '\n</script>\n<!-- /SEO-BLOCK-v2 -->')


def apply_head(src, file, title, block_args):
    m = BLOCK.search(src)
    if not m:
        sys.exit(file + ': add "<!-- SEO-BLOCK-v2 --><!-- /SEO-BLOCK-v2 -->" to its <head>')
    block = head_block(file, title, *block_args[:-1], icons=icon_tags(file), person=block_args[-1])
    src = src[:m.start()] + block + src[m.end():]
    return re.sub(r'<title>.*?</title>', lambda _: '<title>%s</title>' % esc(title), src, count=1, flags=re.S)


def related_section(p):
    sec = SITE['sections'][p['section']]
    by_code = {c['code']: c for c in all_courses()}
    rows = []

    def link(href, label, external=False):
        return '<a href="%s"%s>%s</a>' % (esc(href), ' target="_blank" rel="noopener"' if external else '', esc(label))

    rows.append(('Department', link('staff.html#' + sec['anchor'], sec['label'] + ' at ACNHS')))
    if p.get('courses'):
        rows.append(('Related courses', ' · '.join(link('nursing-programs.html#' + course_anchor(c), '%s %s' % (c, by_code[c]['title'])) for c in p['courses'])))
    peers = [q for q in PEOPLE if q['section'] == p['section'] and q is not p]
    if peers:
        rows.append(('Colleagues', ' · '.join(link(q['page'], q['displayName']) for q in peers)))
    if p.get('related'):
        rows.append(('See also', ' · '.join(link(h, t) for h, t in p['related'])))
    if p.get('listWorks'):
        rows.append(('Selected publications', '<ul>' + ''.join('<li>%s. <em>%s</em>, %s%s.</li>' % (
            link(work_url(w), w['title'], True), esc(w['journal']), w['year'], '; ' + esc(w['citation']) if w.get('citation') else '') for w in p['works']) + '</ul>'))
    ext = p.get('sameAs', []) + p.get('references', [])
    if ext:
        rows.append(('Profiles &amp; references', ' · '.join(link(e['url'], e['name'], True) for e in ext)))
    names = ([('<span lang="hy">%s</span>' % esc(p['nameHy']))] if p.get('nameHy') else []) + [esc(n) for n in p.get('alternateNames', [])]
    if names:
        rows.append(('Name also written as', ' · '.join(names)))
    body = '\n'.join('      <div class="acnhs-related-row"><dt>%s</dt><dd>%s</dd></div>' % r for r in rows)
    return ('  <!-- PROFILE-RELATED -->\n  <section class="section-block acnhs-related" aria-labelledby="related-title">\n'
            '    <h2 class="section-title" id="related-title">Related Pages &amp; References</h2>\n    <div class="divider"></div>\n'
            '    <dl>\n%s\n    </dl>\n  </section>\n  <!-- /PROFILE-RELATED -->\n\n' % body)


def portrait_tag(p, images, sizes, attrs):
    im = images[p['slug']]
    return ('<img src="%s" srcset="%s" sizes="%s" width="%d" height="%d" alt="%s" %s>' % (
        im['jpg'], ', '.join('%s %dw' % (v['file'], v['width']) for v in im['webp']), sizes, im['width'], im['height'],
        esc('%s — %s, ACNHS' % (p['displayName'], p['shortRole'])), attrs))


def profile_from_template(p, images):
    t = read('seo/profile-template.html')
    contact = ('<a class="contact-item" href="mailto:%s">%s</a>' % (p['email'], p['email'])) if p.get('email') else \
        '<a class="contact-item" href="contact.html">Contact the College</a>'
    values = {
        'NAME': esc(p['displayName']), 'ROLE': esc(p['shortRole']), 'CREDENTIAL': esc(p.get('credential', '')), 'CONTACT': contact,
        'PORTRAIT': portrait_tag(p, images, '(max-width: 560px) 90vw, 240px', 'fetchpriority="high" decoding="async"'),
        'BIO': '\n'.join('        <p class="section-text">%s</p>' % b for b in p['bio']),
        'FACTS': '\n'.join('      <div class="gov-fact"><div class="gov-fact-label">%s</div><div class="gov-fact-value">%s</div></div>' % (esc(a), esc(b)) for a, b in p['facts']),
    }
    return re.sub(r'\{\{(\w+)\}\}', lambda m: values[m[1]], t)


# ── Static copy of the catalog tables (crawlers that do not run JavaScript see the same content) ─

def find_node():
    if shutil.which('node'):
        return 'node'
    base = os.path.join(ROOT, '.tools')
    for d in sorted(os.listdir(base)) if os.path.isdir(base) else []:
        n = os.path.join(base, d, 'bin', 'node')
        if os.path.exists(n):
            return n
    return None


def prerender(src):
    node = find_node()
    if not node:
        print('note: node not found, catalog tables were not re-rendered')
        return src
    out = json.loads(subprocess.run([node, 'scripts/prerender_curriculum.js'], check=True, capture_output=True, text=True).stdout)
    for el_id, content in out['blocks'].items():
        pattern = r'(<div id="%s"[^>]*>)(?:<!-- static -->.*?<!-- /static -->)?(</div>)' % el_id
        src, n = re.subn(pattern, lambda m: m[1] + '<!-- static -->' + content + '<!-- /static -->' + m[2], src, flags=re.S)
        if n != 1:
            sys.exit('academic-catalog.html: #%s not found' % el_id)
    return fill_metrics(src)


def fill_metrics(src):
    def value(m):
        prog, metric = m[2].split('.')
        p = next(x for x in PROGRAMS if x['id'] == ('asn' if prog == 'adn' else prog))
        v = {'credits': str(p['credits']), 'creditsLabel': '%d Credits (listed courses)' % p['credits'],
             'clinical': format(p['clinical'], ','), 'years': str(p['years'])}.get(metric)
        return m[1] + (v if v is not None else m[3])
    return re.sub(r'(<[^<>]*data-cur="([\w.]+)"[^<>]*>)([^<]*)', value, src)


def program_table():
    rows = []
    for c in all_courses():
        cells = ''
        for p in PROGRAMS:
            x = c['in'].get(p['id'])
            if not x:
                cells += '<td class="num">—</td><td>—</td>'
            else:
                detail = hours_text(x).replace(' hours', '') or 'Hours not itemized'
                cells += '<td class="num">%s</td><td>Sem. %d · %s</td>' % (x['credits'] if x['credits'] is not None else '—', x['semester'], esc(detail))
        rows.append('          <tr id="%s"><th scope="row"><span class="code">%s</span> %s</th>%s</tr>' % (course_anchor(c['code']), esc(c['code']), esc(c['title']), cells))
    totals = ''.join('<td class="num">%d</td><td>%s clinical-course hours</td>' % (p['credits'], format(p['clinical'], ',')) for p in PROGRAMS)
    return '\n'.join(rows) + '\n          <tr class="total"><th scope="row">Total (listed courses)</th>%s</tr>' % totals


def faculty_by_course():
    by_code = {c['code']: c for c in all_courses()}
    out = []
    for code in sorted({c for p in PEOPLE for c in p.get('courses', [])}, key=lambda c: list(by_code).index(c)):
        who = ' · '.join('<a href="%s">%s</a>' % (p['page'], esc(p['displayName'])) for p in PEOPLE if code in p.get('courses', []))
        out.append('      <div class="acnhs-related-row"><dt><a href="#%s">%s %s</a></dt><dd>%s</dd></div>' % (course_anchor(code), code, esc(by_code[code]['title']), who))
    return '\n'.join(out)


def fill_generated(src):
    for name, fn in (('PROGRAM-TABLE', program_table), ('FACULTY-BY-COURSE', faculty_by_course)):
        pat = re.compile(r'(<!-- %s -->\n).*?([ \t]*<!-- /%s -->)' % (name, name), re.S)
        if pat.search(src):
            src = pat.sub(lambda m: m[1] + fn() + '\n' + m[2], src)
    return src


# ── Build ──────────────────────────────────────────────────────────────────────────────────

def build():
    images = json.load(open(IMAGES_FILE, encoding='utf-8'))
    old_mod = json.load(open(LASTMOD_FILE, encoding='utf-8')) if os.path.exists(LASTMOD_FILE) else {}
    lastmod, files = {}, {}

    def modified(file, body):
        digest = hashlib.sha256(BLOCK.sub('', body).encode()).hexdigest()[:16]
        prev = old_mod.get(file)
        lastmod[file] = prev if prev and prev['hash'] == digest else {'hash': digest, 'date': date.today().isoformat()}
        return lastmod[file]['date']

    for page in SITE['pages']:
        f = page['file']
        src = fill_generated(fill_metrics(read(f)))
        if page.get('prerender'):
            src = prerender(src)
        img, alt = PAGE_IMAGES[page['image']]
        src = apply_head(src, f, page['title'], (page['description'], img, alt, page_graph(page, src, images, modified(f, src)), None))
        files[f] = src
        if page.get('copyTo'):
            files[page['copyTo']] = src

    for p in PEOPLE:
        f = p['page']
        src = profile_from_template(p, images) if p.get('generated') else RELATED.sub('', read(f))
        end = src.find('</div><!-- /.pres-container -->')
        if end < 0:
            sys.exit(f + ': "</div><!-- /.pres-container -->" marker is missing')
        src = src[:end].rstrip() + '\n\n' + related_section(p) + src[end:]
        card = 'assets/images/og/%s.jpg' % p['slug']
        alt = '%s — %s, Armenian College of Nursing & Health Sciences' % (p['displayName'], p['shortRole'])
        src = apply_head(src, f, p['title'], (p['metaDescription'], card, alt, person_graph(p, images, modified(f, src)), p))
        files[f] = src

    rows = []
    for f in [p['file'] for p in SITE['pages']] + [p['page'] for p in PEOPLE]:
        person = next((p for p in PEOPLE if p['page'] == f), None)
        image = '<image:image><image:loc>%s/%s</image:loc></image:image>' % (ORIGIN, images[person['slug']]['jpg']) if person else ''
        rows.append('  <url><loc>%s</loc><lastmod>%s</lastmod>%s</url>' % (url_of(f), lastmod[f]['date'], image))
    files['sitemap.xml'] = ('<?xml version="1.0" encoding="UTF-8"?>\n<!-- Generated by scripts/build_seo.py -->\n'
                            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n'
                            + '\n'.join(rows) + '\n</urlset>\n')
    files[LASTMOD_FILE] = json.dumps(lastmod, indent=1, sort_keys=True) + '\n'
    return files


# ── Validation ─────────────────────────────────────────────────────────────────────────────

class Page(HTMLParser):
    def __init__(self, src):
        super().__init__(convert_charrefs=True)
        self.h1 = 0
        self.refs, self.ids, self.no_alt, self.meta = [], set(), [], {}
        self.feed(src)

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if a.get('id'):
            self.ids.add(a['id'])
        if tag == 'h1':
            self.h1 += 1
        if tag == 'img' and 'alt' not in a:
            self.no_alt.append(a.get('src'))
        if tag == 'meta' and a.get('name'):
            self.meta.setdefault(a['name'].lower(), []).append(a.get('content') or '')
        for k in ('href', 'src', 'poster'):
            if a.get(k) and tag != 'base':
                self.refs.append(a[k])
        if a.get('srcset'):
            self.refs += [s.strip().split(' ')[0] for s in a['srcset'].split(',')]


def published_files():
    """Exact-case paths: GitHub Pages is case-sensitive even though macOS is not."""
    out = subprocess.run(['git', '-c', 'core.quotepath=off', 'ls-files', '-co', '--exclude-standard', '-z'], capture_output=True, text=True, check=True).stdout
    return set(out.split('\0'))


def ld_problems(graph):
    ids, refs, problems = set(), set(), []

    def walk(n):
        if isinstance(n, list):
            for x in n:
                walk(x)
        elif isinstance(n, dict):
            if '@id' in n:
                (refs if set(n) == {'@id'} else ids).add(n['@id'])
            for v in n.values():
                walk(v)
    walk(graph)
    problems += ['JSON-LD reference without a node: ' + r for r in sorted(refs - ids)]
    need = {'Person': ['name', 'url'], 'ProfilePage': ['mainEntity', 'dateModified'], 'Course': ['name', 'description', 'provider'],
            'BreadcrumbList': ['itemListElement'], 'WebSite': ['name', 'url'], 'FAQPage': ['mainEntity'], 'ScholarlyArticle': ['headline', 'author']}
    for n in graph:
        for k in need.get(n['@type'] if isinstance(n['@type'], str) else '', []):
            if not n.get(k):
                problems.append('%s is missing %s' % (n['@type'], k))
    return problems


def validate(files):
    errors, have = [], published_files() | set(files)
    pages = {f: Page(s) for f, s in files.items() if f.endswith('.html')}
    indexable = [p['file'] for p in SITE['pages']] + [p['page'] for p in PEOPLE]
    seen = {}
    for f in indexable:
        src, pg = files[f], pages[f]
        err = lambda m: errors.append('%s: %s' % (f, m))
        title = html.unescape(re.search(r'<title>(.*?)</title>', src, re.S)[1])
        desc = pg.meta.get('description', [''])
        if len(title) > 65: err('title is %d characters (max 65)' % len(title))
        if len(desc) != 1: err('%d meta descriptions' % len(desc))
        if not 100 <= len(desc[0]) <= 165: err('description is %d characters (100–165)' % len(desc[0]))
        for kind, v in (('title', title), ('description', desc[0])):
            if (kind, v) in seen: err('duplicate %s with %s' % (kind, seen[kind, v]))
            seen[kind, v] = f
        if pg.h1 != 1: err('%d <h1> elements' % pg.h1)
        if len(pg.meta.get('robots', [])) != 1 or 'noindex' in pg.meta['robots'][0]: err('robots meta tag')
        if src.count('rel="canonical"') != 1: err('canonical link count')
        if [t for t in ICON_TAG.findall(src) if '${' not in t] != icon_tags(f): err('icon tags differ from ICONS')
        if pg.no_alt: err('images without alt: %s' % pg.no_alt)
        blocks = re.findall(r'<script type="application/ld\+json">(.*?)</script>', src, re.S)
        if len(blocks) != 1: err('%d JSON-LD blocks' % len(blocks))
        for b in blocks:
            graph = json.loads(b)['@graph']
            for m in ld_problems(graph): err(m)
            person = next((p for p in PEOPLE if p['page'] == f), None)
            for n in graph:
                if n['@type'] == 'ScholarlyArticle' and {'@id': person_id(person)} not in n['author']: err('not listed as an author of ' + n['url'])
        for r in pg.refs:
            if '${' in r or re.match(r'(mailto|tel|data|javascript|https?|blob):', r) and not r.startswith(ORIGIN):
                continue
            parts = urlsplit(urljoin(url_of(f), r))
            target = unquote(parts.path).lstrip('/') or 'index.html'
            if target not in have: err('broken link ' + r)
            elif parts.fragment and target in pages and parts.fragment not in pages[target].ids and target in ('staff.html', 'nursing-programs.html', 'index.html'):
                err('missing anchor ' + r)
    linked = {urlsplit(r).path for r in pages['staff.html'].refs}
    errors += ['staff.html: no card links to ' + p['page'] for p in PEOPLE if p['page'] not in linked]
    for f in sorted(have):
        if f.endswith(('.html', '.js')) and not f.startswith('node_modules/') and os.path.exists(f) and FALSE_CLAIMS.search(files.get(f) or read(f)):
            errors.append(f + ': contains a withdrawn accreditation or licensing claim (FALSE_CLAIMS)')
        if not f.endswith('.html') or f in indexable or re.match(r'(google[0-9a-f]+\.html$|partials/|node_modules/|seo/)', f) or not os.path.exists(f):
            continue
        s = files.get(f) or read(f)
        if 'http-equiv="refresh"' in s:  # redirect stubs
            continue
        copy = any(p.get('copyTo') == f for p in SITE['pages'])
        if not copy and not re.search(r'<meta[^>]+name="robots"[^>]+noindex', s, re.I):
            errors.append(f + ': not in seo/site.json or seo/people.json, so it must have <meta name="robots" content="noindex, nofollow">')
    return errors


# ── Images ─────────────────────────────────────────────────────────────────────────────────

def make_images():
    from PIL import Image, ImageDraw, ImageFont
    os.makedirs('assets/images/faculty', exist_ok=True)
    os.makedirs('assets/images/og', exist_ok=True)
    index = {}
    font = lambda name, size: ImageFont.truetype('assets/fonts/%s.woff' % name, size)
    navy, gold, cream, soft = (4, 17, 31), (201, 168, 76), (240, 227, 188), (200, 191, 178)

    def wrap(draw, text, f, width):
        lines, cur = [], ''
        for w in text.split():
            t = (cur + ' ' + w).strip()
            if draw.textlength(t, font=f) <= width or not cur: cur = t
            else: lines.append(cur); cur = w
        return lines + [cur]

    def card(path, title, subtitle, picture, round_picture):
        im = Image.new('RGB', (1200, 630), navy)
        d = ImageDraw.Draw(im)
        for y in range(630):
            d.line([(0, y), (1200, y)], fill=tuple(int(a + (b - a) * y / 630) for a, b in zip((4, 17, 31), (12, 36, 68))))
        if round_picture:
            pic = picture.resize((340, 340), Image.LANCZOS)
            im.paste(pic.convert('RGB'), (70, 145), pic.getchannel('A'))
            x = 470
        else:
            w, h = picture.size
            box = min(w / 400, h / 510)
            cw, ch = int(400 * box), int(510 * box)
            im.paste(picture.crop(((w - cw) // 2, 0, (w - cw) // 2 + cw, ch)).resize((400, 510), Image.LANCZOS), (60, 60))
            d.rectangle([59, 59, 460, 570], outline=gold, width=2)
            x = 510
        d.rectangle([28, 28, 1171, 601], outline=(92, 80, 48), width=1)
        y = 118
        for line in ('ARMENIAN COLLEGE OF NURSING', '& HEALTH SCIENCES'):
            d.text((x, y), line, font=font('Inter-700', 20), fill=gold); y += 30
        d.line([(x, y + 14), (x + 64, y + 14)], fill=gold, width=2); y += 44
        size = 60
        while size > 42 and len(wrap(d, title, font('PlayfairDisplay-800', size), 630)) > 2: size -= 4
        for line in wrap(d, title, font('PlayfairDisplay-800', size), 630):
            d.text((x, y), line, font=font('PlayfairDisplay-800', size), fill=cream); y += int(size * 1.25)
        y += 16
        for line in wrap(d, subtitle, font('Inter-500', 26), 630):
            d.text((x, y), line, font=font('Inter-500', 26), fill=soft); y += 38
        d.text((x, 540), 'WWW.ACNHS.AM', font=font('Inter-600', 18), fill=gold)
        im.save(path, quality=86, optimize=True, progressive=True)

    seal = Image.open('assets/acnhs-seal.png').convert('RGBA')
    card(PAGE_IMAGES['home'][0], 'Nursing College in Yerevan, Armenia', 'BSN and ASN nursing programs taught in English', seal, True)
    def portrait(key, source):
        src = Image.open(source).convert('RGB')
        base = 'assets/images/faculty/' + key
        width = min(1200, src.width)
        full = src.resize((width, round(src.height * width / src.width)), Image.LANCZOS)
        full.save(base + '.jpg', quality=84, optimize=True, progressive=True)
        webp = []
        for w in (360, 720):
            src.resize((w, round(src.height * w / src.width)), Image.LANCZOS).save('%s-%d.webp' % (base, w), quality=80, method=6)
            webp.append({'file': '%s-%d.webp' % (base, w), 'width': w})
        index[key] = {'jpg': base + '.jpg', 'width': full.width, 'height': full.height, 'webp': webp}
        return src

    for p in PEOPLE:
        src = portrait(p['slug'], p['photoSource'])
        for extra in p.get('extraPhotos', []):
            portrait(extra['key'], extra['source'])
        card('assets/images/og/%s.jpg' % p['slug'], p['displayName'], p['shortRole'], src, False)
    with open(IMAGES_FILE, 'w', encoding='utf-8') as f:
        json.dump(index, f, indent=1)
        f.write('\n')
    print('images: %d portraits' % len(index))


def main():
    check = '--check' in sys.argv
    if '--images' in sys.argv:
        make_images()
    files = build()
    stale = [f for f, s in files.items() if not os.path.exists(f) or read(f) != s]
    errors = validate(files)
    if check:
        errors += ['%s is out of date: run python3 scripts/build_seo.py' % f for f in stale]
    else:
        for f in stale:
            with open(f, 'w', encoding='utf-8', newline='') as out:
                out.write(files[f])
        print('updated %d file(s)' % len(stale))
    for e in errors:
        print('ERROR ' + e)
    print('%d indexable pages, %d people, %d error(s)' % (len(SITE['pages']) + len(PEOPLE), len(PEOPLE), len(errors)))
    sys.exit(1 if errors else 0)


if __name__ == '__main__':
    main()
