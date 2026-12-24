#!/usr/bin/env python3
"""Tell Bing and other IndexNow search engines which sitemap pages changed in the last two days.

Runs automatically after each GitHub Pages deployment (.github/workflows/seo.yml).
The key file in the site root is public by design: it only proves that we control the domain.
"""
import json
import re
import urllib.request
from datetime import date, timedelta

HOST = 'www.acnhs.am'
KEY = 'c42763a7b02e972545f825963b0108fe'

sitemap = open('sitemap.xml', encoding='utf-8').read()
since = (date.today() - timedelta(days=2)).isoformat()
urls = [u for u, d in re.findall(r'<loc>([^<]+)</loc><lastmod>([^<]+)</lastmod>', sitemap) if d >= since]
if not urls:
    print('No recently changed pages')
else:
    body = json.dumps({'host': HOST, 'key': KEY, 'keyLocation': 'https://%s/%s.txt' % (HOST, KEY), 'urlList': urls}).encode()
    req = urllib.request.Request('https://api.indexnow.org/indexnow', body, {'Content-Type': 'application/json; charset=utf-8'})
    print(len(urls), 'URLs submitted, HTTP', urllib.request.urlopen(req, timeout=30).status)
