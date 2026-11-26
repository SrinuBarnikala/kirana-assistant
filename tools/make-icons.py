"""Generate the PWA icons (run once: python tools/make-icons.py). Needs Pillow; not needed at runtime."""
import os
from PIL import Image, ImageDraw, ImageFont

OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'icons')
os.makedirs(OUT, exist_ok=True)
GREEN = (20, 112, 63, 255)
DARK = (14, 85, 48, 255)
WHITE = (255, 255, 255, 255)
AMBER = (255, 196, 61, 255)
FONT = 'C:/Windows/Fonts/gautamib.ttf'


def make(size, maskable=False):
    img = Image.new('RGBA', (size, size), GREEN if maskable else (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if not maskable:
        d.rounded_rectangle((0, 0, size - 1, size - 1), radius=int(size * .22), fill=GREEN)
    # safe zone: maskable icons keep content inside the central 80%
    s = size * (.62 if maskable else .74)
    cx, cy = size / 2, size / 2
    # shopping basket
    bw, bh = s * .86, s * .5
    left, top = cx - bw / 2, cy - s * .02
    d.rounded_rectangle((left, top, left + bw, top + bh), radius=bh * .22, fill=WHITE)
    d.arc((cx - bw * .32, cy - s * .42, cx + bw * .32, cy + s * .26), 200, 340, fill=WHITE, width=max(3, int(size * .035)))
    # rupee sign on the basket
    try:
        font = ImageFont.truetype(FONT, int(bh * .78))
        d.text((cx, top + bh * .52), '₹', font=font, fill=DARK, anchor='mm')
    except Exception:
        d.text((cx, top + bh * .5), 'Rs', fill=DARK, anchor='mm')
    # little amber dot (mic hint)
    r = s * .09
    d.ellipse((cx + bw * .30 - r, top - s * .2 - r, cx + bw * .30 + r, top - s * .2 + r), fill=AMBER)
    return img


make(192).save(os.path.join(OUT, 'icon-192.png'))
make(512).save(os.path.join(OUT, 'icon-512.png'))
make(512, maskable=True).save(os.path.join(OUT, 'icon-maskable-512.png'))
print('icons written to', os.path.abspath(OUT))
