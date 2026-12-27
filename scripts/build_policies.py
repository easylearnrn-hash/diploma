#!/usr/bin/env python3
"""Fills every page that shows student policies from policies/policies.md, the only place where they are written.

  python3 scripts/build_policies.py           rebuild
  python3 scripts/build_policies.py --check   verify only

Output: help-handbook.html (all policies), help-appeals.html (appeals and remediation), js/policies-data.js (Policies tab of the portal).
"""
import datetime
import html
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FIRST = 3   # §1 and §2 of the handbook introduce the college and its programs


def inline(text):
    text = html.escape(text, quote=False)
    text = re.sub(r'\*\*(.+?)\*\*', r'<strong>\1</strong>', text)
    text = re.sub(r'(?<![\w*])\*([^*]+?)\*(?![\w*])', r'<em>\1</em>', text)
    return re.sub(r'\b([\w.-]+@acnhs\.am)\b', r'<a href="mailto:\1">\1</a>', text)


def blocks(lines):
    """Paragraphs, lists and tables of one section as HTML."""
    out = []
    for block in re.split(r'\n\s*\n', '\n'.join(lines).strip()):
        rows = [row for row in block.split('\n') if row.strip()]
        while rows:
            kind = 'list' if rows[0].startswith('- ') else 'table' if rows[0].startswith('|') else 'text'
            same = lambda row: ('list' if row.startswith('- ') else 'table' if row.startswith('|') else 'text') == kind
            part = []
            while rows and same(rows[0]):
                part.append(rows.pop(0))
            if kind == 'list':
                out.append('<ul>' + ''.join(f'<li>{inline(row[2:])}</li>' for row in part) + '</ul>')
            elif kind == 'table':
                cells = [[inline(cell.strip()) for cell in row.strip('|').split('|')] for row in part]
                head = ''.join(f'<th scope="col">{cell}</th>' for cell in cells[0])
                body = ''.join('<tr>' + ''.join(f'<td data-label="{re.sub("<[^>]+>", "", name)}">{cell}</td>' for name, cell in zip(cells[0], row)) + '</tr>' for row in cells[2:])
                out.append(f'<table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table>')
            else:
                out.append(f'<p>{inline(" ".join(part))}</p>')
    return '\n'.join(out)


def read():
    text = re.sub(r'(?s)<!--.*?-->', '', (ROOT / 'policies/policies.md').read_text())
    meta = dict(re.findall(r'(?m)^(version|effective): *(.+)$', text.split('\n# ')[0]))
    policies = []
    for number, chunk in enumerate(re.split(r'(?m)^# ', text)[1:], FIRST):
        title, rest = chunk.split('\n', 1)
        name, ident = re.fullmatch(r'(.+?) \{#([\w-]+)\}', title.strip()).groups()
        summary = re.search(r'(?m)^> (.+)$', rest).group(1)
        sections = [{'number': f'{number}.{n}', 'title': part.split('\n', 1)[0].strip(), 'html': blocks(part.split('\n', 1)[1].split('\n'))}
                    for n, part in enumerate(re.split(r'(?m)^## ', rest)[1:], 1)]
        policies.append({'id': ident, 'number': number, 'title': name, 'summary': summary, 'sections': sections})
    assert len({policy['id'] for policy in policies}) == len(policies), 'policy ids must be unique'
    return meta, policies


def show_date(value):
    return 'Draft, not yet in force' if value == 'draft' else datetime.date.fromisoformat(value).strftime('%B %-d, %Y')


def section_html(section, tag='h3'):
    return f'<{tag} class="sub-heading" id="p{section["number"].replace(".", "-")}">{section["number"]} {html.escape(section["title"], quote=False)}</{tag}>\n{section["html"]}'


def fill(page, name, content):
    """Replaces what is between <!-- POLICIES:name --> and <!-- /POLICIES:name -->."""
    pattern = re.compile(rf'(<!-- POLICIES:{name} -->).*?(<!-- /POLICIES:{name} -->)', re.S)
    assert len(pattern.findall(page)) == 1, f'marker {name} is missing'
    return pattern.sub(lambda m: f'{m[1]}\n{content}\n{m[2]}', page)


def build():
    meta, policies = read()
    by_id = {policy['id']: policy for policy in policies}
    out = {}

    page = (ROOT / 'help-handbook.html').read_text()
    page = fill(page, 'toc', '\n'.join(f'<a href="#{p["id"]}">{html.escape(p["title"], quote=False)}</a>' for p in policies))
    page = fill(page, 'edition', f'Edition <span>{meta["version"]}</span> · {"" if meta["effective"] == "draft" else "Effective "}<span>{show_date(meta["effective"])}</span><br><a href="help-handbook-2026-2027.html">Previous edition</a>')
    page = fill(page, 'all', '\n\n'.join(
        f'<section class="section policy" id="{p["id"]}">\n<h2 class="section-title"><span class="sec-num">§ {p["number"]}</span> {html.escape(p["title"], quote=False)}</h2>\n'
        f'<p class="policy-summary">{inline(p["summary"])}</p>\n' + '\n'.join(section_html(s) for s in p['sections']) + '\n</section>' for p in policies))
    out['help-handbook.html'] = page

    page = (ROOT / 'help-appeals.html').read_text()
    appeals, assessment = by_id['policy-grievance'], by_id['policy-assessment']
    parts = appeals['sections'] + [s for s in assessment['sections'] if s['title'] in ('Remediation', 'Repeating a course', 'Failure of two nursing courses')]
    assert len(parts) == len(appeals['sections']) + 3
    page = fill(page, 'appeals', '\n'.join(f'<section class="content-section policy">\n<h2 class="section-title">{html.escape(s["title"], quote=False)}</h2>\n{s["html"]}\n</section>' for s in parts))
    page = fill(page, 'edition', f'Edition {meta["version"]} · {show_date(meta["effective"])}')
    out['help-appeals.html'] = page

    data = {'version': meta['version'], 'effective': meta['effective'], 'effectiveText': show_date(meta['effective']),
            'policies': [{'id': p['id'], 'title': p['title'], 'summary': p['summary'], 'html': '\n'.join(section_html(s, 'h5').replace(' class="sub-heading"', '').replace(' id="p', ' data-section="p') for s in p['sections'])} for p in policies]}
    out['js/policies-data.js'] = '/* Generated by scripts/build_policies.py from policies/policies.md. Do not edit. */\nwindow.ACNHS_POLICIES = ' + json.dumps(data, ensure_ascii=False, indent=1) + ';\n'
    return out


if __name__ == '__main__':
    old = [name for name, text in build().items() if not (ROOT / name).exists() or (ROOT / name).read_text() != text]
    if '--check' in sys.argv:
        if old:
            sys.exit('Out of date: ' + ', '.join(old) + '. Run python3 scripts/build_policies.py')
        print('Policy pages are up to date.')
    else:
        for name, text in build().items():
            (ROOT / name).write_text(text)
        print('Written: ' + (', '.join(old) or 'nothing changed'))
