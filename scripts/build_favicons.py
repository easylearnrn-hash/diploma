#!/usr/bin/env python3
"""Create every favicon from the original seal (needs Pillow): python3 scripts/build_favicons.py

The seal must never be redrawn, simplified or recoloured. This script only resizes it. It fills the whole canvas, edge to edge.
"""
import os

from PIL import Image

os.chdir(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
Image.MAX_IMAGE_PIXELS = None

seal = Image.open('assets/Logo REAL ACNHS.png').convert('RGBA')
seal = seal.crop(seal.getchannel('A').getbbox())
icons = {n: seal.resize((n, n), Image.LANCZOS) for n in (16, 32, 48, 96, 180, 192, 256, 512)}

for n in (16, 32, 48, 96, 192, 512):
    icons[n].save('assets/favicon-%d.png' % n, optimize=True)

# favicon.ico also carries large sizes, so no crawler is left with a low-resolution icon
order = [256, 192, 96, 48, 32, 16]
icons[256].save('favicon.ico', format='ICO', sizes=[(n, n) for n in order], append_images=[icons[n] for n in order[1:]])

# iOS replaces transparency with black, so the area outside the round seal gets the site's navy
touch = Image.new('RGB', (180, 180), (4, 17, 31))
touch.paste(icons[180], (0, 0), icons[180])
touch.save('apple-touch-icon.png', optimize=True)
