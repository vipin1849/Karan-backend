#!/usr/bin/env python3
"""Generate premium product scene images for Karan Royal Foods.

Every product is shown large on a wooden table against a light premium
background, with a brass bowl of its ingredient beside it (mustard seeds
next to sarso oil, wheat next to atta, and so on) - the way a customer
actually decides to buy. 12 products use the real transparent pack photos
from ~/workspace/karan-royal-foods/products/transparent/ when present;
the rest use a designed 3D-style pack (bag / bottle / jar / tin / pouch /
cup / box) drawn at high resolution. Output: 1600x1600 JPG scene saved as
<slug>.png (same paths the apps already use) plus 2400x800 wide banners.

Usage: python3 tools/generate-product-images.py [out_dir ...]
Default out dirs: backend/public, website/public, owner-dashboard/public
(images/products + images/banners under each). App asset copies are made
by the caller (rsync) so this script stays dependency-light (Pillow only).
"""
import math
import os
import random
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TRANSPARENT_DIR = os.path.expanduser("~/workspace/karan-royal-foods/products/transparent")
FONT_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
FONT_SERIF = "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf"
S = 1600  # scene size (high-res; displayed at card size it stays crisp)

# slug -> (display name, pack type, main colour, accent, ingredient colours, wall tint)
P = {
    "atta-whole-wheat-flour": ("Atta", "bag", (122, 22, 40), (201, 162, 39), [(214, 178, 106), (190, 148, 74)], (253, 243, 222)),
    "maida": ("Maida", "bag", (146, 32, 52), (243, 210, 122), [(250, 246, 236), (238, 228, 205)], (253, 246, 230)),
    "besan-gram-flour": ("Besan", "bag", (180, 106, 20), (255, 214, 120), [(240, 196, 92), (222, 168, 60)], (254, 244, 214)),
    "suji-semolina": ("Suji", "bag", (168, 84, 24), (255, 220, 150), [(246, 222, 160), (230, 196, 120)], (254, 246, 224)),
    "desi-ghee": ("Desi Ghee", "jar", (176, 116, 10), (255, 222, 130), [(250, 214, 110), (240, 190, 70)], (254, 246, 214)),
    "masoor-dal": ("Masoor Dal", "bag", (196, 84, 32), (255, 190, 120), [(232, 122, 62), (210, 96, 44)], (254, 240, 224)),
    "moong-dal": ("Moong Dal", "bag", (74, 124, 42), (220, 240, 170), [(196, 214, 110), (160, 190, 80)], (240, 248, 224)),
    "arhar-dal-toor": ("Arhar Dal", "bag", (206, 140, 26), (255, 226, 150), [(240, 196, 92), (220, 166, 56)], (254, 246, 218)),
    "chana-dal": ("Chana Dal", "bag", (188, 128, 30), (255, 222, 150), [(238, 198, 110), (216, 168, 76)], (254, 246, 222)),
    "urad-dal": ("Urad Dal", "bag", (52, 52, 66), (220, 220, 235), [(70, 66, 78), (240, 238, 230)], (240, 240, 246)),
    "sarso-oil-mustard-oil": ("Sarso Oil", "bottle", (214, 150, 16), (122, 22, 40), [(96, 64, 30), (120, 84, 38)], (254, 246, 208)),
    "moongphali-oil-groundnut-oil": ("Moongphali Oil", "bottle", (200, 124, 22), (122, 22, 40), [(216, 170, 110), (190, 140, 84)], (254, 244, 218)),
    "refined-oil": ("Refined Oil", "bottle", (232, 178, 44), (30, 110, 160), [(250, 226, 140), (240, 204, 96)], (246, 248, 232)),
    "coconut-oil": ("Coconut Oil", "bottle", (240, 246, 248), (34, 130, 84), [(250, 250, 246), (120, 84, 52)], (232, 248, 240)),
    "basmati-rice": ("Basmati Rice", "bag", (122, 22, 40), (201, 162, 39), [(252, 248, 238), (240, 232, 210)], (253, 244, 226)),
    "regular-rice": ("Regular Rice", "bag", (34, 110, 84), (220, 245, 220), [(252, 248, 238), (238, 230, 206)], (238, 248, 236)),
    "cow-milk": ("Cow Milk", "pouch", (250, 250, 250), (30, 110, 190), [(255, 255, 255), (240, 246, 252)], (234, 244, 254)),
    "buffalo-milk": ("Buffalo Milk", "pouch", (250, 250, 250), (122, 22, 40), [(255, 255, 255), (244, 240, 232)], (250, 240, 238)),
    "dahi-curd": ("Dahi", "cup", (250, 250, 248), (34, 140, 84), [(255, 255, 252), (240, 246, 238)], (238, 250, 240)),
    "matha-chaas": ("Matha Chaas", "bottle", (246, 250, 246), (34, 140, 84), [(250, 252, 248), (220, 240, 222)], (238, 250, 240)),
    "cheese": ("Cheese", "box", (246, 190, 44), (180, 90, 16), [(252, 214, 96), (246, 190, 60)], (254, 248, 218)),
    "paneer": ("Paneer", "box", (252, 252, 248), (34, 140, 84), [(255, 255, 252), (244, 246, 238)], (240, 250, 240)),
    "mawa": ("Mawa", "box", (246, 236, 214), (160, 96, 30), [(250, 240, 220), (238, 222, 188)], (253, 246, 230)),
    "khoya": ("Khoya", "box", (244, 232, 206), (150, 88, 28), [(248, 238, 216), (236, 218, 180)], (253, 246, 230)),
    "butter": ("Butter", "box", (252, 226, 120), (200, 140, 20), [(254, 236, 150), (250, 220, 110)], (254, 250, 222)),
    "cream": ("Cream", "cup", (252, 250, 246), (190, 60, 90), [(255, 255, 252), (250, 240, 238)], (254, 242, 242)),
    "lassi": ("Lassi", "bottle", (252, 246, 238), (220, 120, 30), [(255, 250, 240), (250, 232, 210)], (254, 246, 228)),
    "shrikhand": ("Shrikhand", "cup", (252, 240, 200), (210, 140, 24), [(254, 244, 208), (250, 228, 170)], (254, 248, 224)),
    "sugar": ("Sugar", "bag", (252, 252, 252), (30, 110, 190), [(255, 255, 255), (242, 246, 252)], (238, 246, 254)),
    "salt": ("Salt", "bag", (252, 252, 252), (34, 140, 84), [(255, 255, 255), (240, 248, 244)], (240, 250, 244)),
    "haldi-powder-turmeric": ("Haldi Powder", "box", (240, 170, 20), (160, 90, 10), [(250, 196, 44), (236, 166, 26)], (254, 248, 212)),
    "lal-mirch-powder": ("Lal Mirch", "box", (196, 36, 28), (255, 170, 130), [(220, 52, 36), (196, 36, 28)], (254, 238, 230)),
    "garam-masala": ("Garam Masala", "box", (122, 62, 26), (255, 205, 130), [(140, 84, 44), (104, 60, 30)], (250, 240, 226)),
    "chai-patti-tea": ("Chai Patti", "box", (34, 96, 54), (220, 245, 205), [(66, 52, 34), (44, 36, 24)], (238, 248, 236)),
    "honey-shahad": ("Honey", "jar", (232, 160, 24), (140, 84, 16), [(250, 196, 66), (238, 170, 34)], (254, 248, 216)),
    "badam-almonds": ("Badam", "box", (150, 92, 48), (255, 222, 170), [(176, 118, 66), (150, 94, 50)], (252, 242, 226)),
    "kaju-cashews": ("Kaju", "box", (176, 44, 52), (255, 224, 180), [(246, 232, 204), (236, 216, 178)], (254, 242, 232)),
    "kishmish-raisins": ("Kishmish", "box", (110, 52, 110), (245, 220, 245), [(96, 58, 66), (130, 84, 72)], (248, 240, 250)),
    "choker-wheat-bran": ("Choker", "sack", (190, 150, 92), (110, 76, 36), [(214, 178, 116), (192, 152, 88)], (250, 242, 222)),
    "sarso-khal-mustard-cake": ("Sarso Khal", "sack", (150, 110, 58), (96, 64, 30), [(120, 88, 48), (96, 66, 34)], (250, 242, 220)),
    "binola-khal-cottonseed-cake": ("Binola Khal", "sack", (170, 138, 86), (110, 82, 44), [(190, 158, 104), (164, 130, 78)], (250, 244, 224)),
    "moongphali-khal-groundnut-cake": ("Moongphali Khal", "sack", (180, 132, 78), (120, 80, 40), [(204, 162, 104), (180, 134, 80)], (252, 244, 222)),
    "chana-churi": ("Chana Churi", "sack", (198, 156, 92), (130, 94, 44), [(222, 184, 118), (200, 158, 92)], (252, 246, 226)),
    "makka-daliya-maize": ("Makka Daliya", "sack", (232, 186, 62), (170, 120, 22), [(248, 208, 92), (236, 186, 58)], (254, 248, 218)),
    "jau-daliya-barley": ("Jau Daliya", "sack", (206, 178, 118), (140, 110, 58), [(228, 204, 150), (208, 178, 116)], (252, 246, 228)),
    "mineral-mixture": ("Mineral Mixture", "bag", (66, 120, 90), (220, 245, 225), [(210, 200, 180), (180, 168, 146)], (240, 248, 240)),
    "pashu-aahar-pellets": ("Pashu Aahar", "sack", (52, 130, 66), (225, 248, 220), [(110, 140, 78), (88, 116, 60)], (238, 250, 236)),
    "bhusa-wheat-straw": ("Bhusa", "sack", (222, 192, 118), (160, 126, 62), [(240, 216, 150), (224, 192, 116)], (252, 248, 228)),
    "distilled-water": ("Distilled Water", "jar", (214, 238, 252), (30, 120, 200), [(226, 244, 254), (196, 230, 250)], (234, 246, 254)),
}

# Real transparent pack photos (3840px) already made for these slugs.
REAL = {
    "atta-whole-wheat-flour": "karan-royal-atta-transparent.png",
    "basmati-rice": "karan-royal-basmati-rice-transparent.png",
    "besan-gram-flour": "karan-royal-besan-transparent.png",
    "matha-chaas": "karan-royal-chaas-transparent.png",
    "cheese": "karan-royal-cheese-transparent.png",
    "dahi-curd": "karan-royal-dahi-transparent.png",
    "desi-ghee": "karan-royal-desi-ghee-transparent.png",
    "maida": "karan-royal-maida-transparent.png",
    "cow-milk": "karan-royal-milk-transparent.png",
    "paneer": "karan-royal-paneer-transparent.png",
    "sarso-oil-mustard-oil": "karan-royal-sarso-oil-transparent.png",
    "suji-semolina": "karan-royal-suji-transparent.png",
}


def font(size, serif=False):
    return ImageFont.truetype(FONT_SERIF if serif else FONT_BOLD, size)


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def scene_bg(w, h, tint):
    img = Image.new("RGB", (w, h), tint)
    d = ImageDraw.Draw(img, "RGBA")
    top = lerp(tint, (255, 255, 255), 0.55)
    for y in range(int(h * 0.72)):
        d.line([(0, y), (w, y)], fill=lerp(top, tint, y / (h * 0.72)))
    # soft glow behind product
    glow = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse([w * 0.08, h * 0.04, w * 0.78, h * 0.78], fill=(255, 255, 255, 70))
    img.paste(Image.alpha_composite(img.convert("RGBA"), glow.filter(ImageFilter.GaussianBlur(90))).convert("RGB"), (0, 0))
    d = ImageDraw.Draw(img, "RGBA")
    # wooden table
    ty = int(h * 0.70)
    for y in range(ty, h):
        t = (y - ty) / max(1, h - ty)
        d.line([(0, y), (w, y)], fill=lerp((196, 142, 92), (146, 96, 56), t))
    rnd = random.Random(7)
    for i in range(7):  # plank seams + grain
        y = ty + int((h - ty) * i / 7)
        d.line([(0, y), (w, y)], fill=(120, 78, 44, 160), width=3)
    for _ in range(90):
        y = rnd.randint(ty + 6, h - 6); x = rnd.randint(0, w - 220); ln = rnd.randint(60, 220)
        d.line([(x, y), (x + ln, y + rnd.randint(-3, 3))], fill=(150, 102, 62, 70), width=2)
    d.rectangle([0, ty, w, ty + 10], fill=(226, 178, 124))
    return img


def shadow(img, cx, cy, rw, rh, alpha=110):
    sh = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(sh).ellipse([cx - rw, cy - rh, cx + rw, cy + rh], fill=(60, 30, 10, alpha))
    img.paste(Image.alpha_composite(img.convert("RGBA"), sh.filter(ImageFilter.GaussianBlur(28))).convert("RGB"), (0, 0))


def crown(d, cx, cy, s, colour):
    pts = [(cx - s, cy + s * 0.55), (cx - s, cy - s * 0.35), (cx - s * 0.45, cy + s * 0.05),
           (cx, cy - s * 0.7), (cx + s * 0.45, cy + s * 0.05), (cx + s, cy - s * 0.35),
           (cx + s, cy + s * 0.55)]
    d.polygon(pts, fill=colour)


def wrap(d, text, fnt, max_w):
    words, lines, cur = text.split(), [], ""
    for wd in words:
        t = (cur + " " + wd).strip()
        if d.textlength(t, font=fnt) <= max_w or not cur:
            cur = t
        else:
            lines.append(cur); cur = wd
    if cur:
        lines.append(cur)
    return lines


def label(d, cx, cy, w, h, name, main, accent):
    d.rounded_rectangle([cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2], radius=36,
                        fill=(255, 251, 240), outline=accent, width=7)
    crown(d, cx, cy - h / 2 + 62, 34, (201, 162, 39))
    d.text((cx, cy - h / 2 + 108), "KARAN ROYAL", font=font(37), fill=(122, 22, 40), anchor="mm")
    size = 74
    while size > 34:
        fnt = font(size, serif=True)
        lines = wrap(d, name.upper(), fnt, w - 56)
        if len(lines) <= 2 and max(d.textlength(x, font=fnt) for x in lines) <= w - 56:
            break
        size -= 6
    fnt = font(size, serif=True)
    lines = wrap(d, name.upper(), fnt, w - 56)[:2]
    y = cy - (len(lines) - 1) * size * 0.58 + 34
    for ln in lines:
        d.text((cx, y), ln, font=fnt, fill=lerp(main, (40, 16, 8), 0.42), anchor="mm")
        y += size * 1.16
    d.text((cx, cy + h / 2 - 44), "PURE  •  NATURAL  •  ROYAL", font=font(29), fill=(150, 110, 40), anchor="mm")


def grad_rect(img, box, c1, c2, radius=40):
    x0, y0, x1, y1 = [int(v) for v in box]
    w, h = x1 - x0, y1 - y0
    g = Image.new("RGB", (1, h))
    for y in range(h):
        g.putpixel((0, y), lerp(c1, c2, y / max(1, h - 1)))
    g = g.resize((w, h))
    mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, w - 1, h - 1], radius=radius, fill=255)
    img.paste(g, (x0, y0), mask)
    return mask


def highlight(img, x, y, w, h, alpha=70):
    hl = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(hl).rounded_rectangle([x, y, x + w, y + h], radius=w // 2, fill=(255, 255, 255, alpha))
    img.paste(Image.alpha_composite(img.convert("RGBA"), hl.filter(ImageFilter.GaussianBlur(16))).convert("RGB"), (0, 0))


def draw_pack(img, slug, cx, bottom, height):
    name, kind, main, accent, _ing, _tint = P[slug]
    d = ImageDraw.Draw(img, "RGBA")
    dark = lerp(main, (0, 0, 0), 0.28)
    light = lerp(main, (255, 255, 255), 0.30)
    top = bottom - height
    if kind == "bottle":
        w = height * 0.40
        grad_rect(img, [cx - w / 2, top + height * 0.20, cx + w / 2, bottom], light, dark, 64)
        d = ImageDraw.Draw(img, "RGBA")
        d.polygon([(cx - w * 0.20, top + height * 0.20), (cx + w * 0.20, top + height * 0.20),
                   (cx + w * 0.13, top + height * 0.07), (cx - w * 0.13, top + height * 0.07)], fill=dark)
        d.rounded_rectangle([cx - w * 0.16, top, cx + w * 0.16, top + height * 0.075], radius=14, fill=(122, 22, 40))
        for i in range(5):
            x = cx - w * 0.13 + i * w * 0.065
            d.line([(x, top + 8), (x, top + height * 0.065)], fill=(243, 210, 122), width=5)
        label(d, cx, top + height * 0.58, w * 0.88, height * 0.46, name, main, accent)
        highlight(img, cx - w * 0.38, top + height * 0.26, 42, height * 0.62)
    elif kind == "jar":
        w = height * 0.62
        grad_rect(img, [cx - w / 2, top + height * 0.14, cx + w / 2, bottom], light, dark, 70)
        d = ImageDraw.Draw(img, "RGBA")
        d.rounded_rectangle([cx - w * 0.54, top, cx + w * 0.54, top + height * 0.15], radius=34, fill=(122, 22, 40))
        d.rectangle([cx - w * 0.54, top + height * 0.115, cx + w * 0.54, top + height * 0.15], fill=(201, 162, 39))
        label(d, cx, top + height * 0.57, w * 0.86, height * 0.52, name, main, accent)
        highlight(img, cx - w * 0.40, top + height * 0.22, 48, height * 0.66)
    elif kind == "pouch":
        w = height * 0.58
        grad_rect(img, [cx - w / 2, top + height * 0.06, cx + w / 2, bottom], (255, 255, 255), lerp(main, accent, 0.18), 46)
        d = ImageDraw.Draw(img, "RGBA")
        d.rectangle([cx - w / 2, top, cx + w / 2, top + height * 0.07], fill=accent)
        d.rectangle([cx - w / 2, bottom - height * 0.06, cx + w / 2, bottom], fill=accent)
        label(d, cx, top + height * 0.50, w * 0.86, height * 0.52, name, accent, accent)
        highlight(img, cx - w * 0.40, top + height * 0.14, 44, height * 0.70, 90)
    elif kind == "cup":
        w = height * 0.72
        d.polygon([(cx - w / 2, top + height * 0.16), (cx + w / 2, top + height * 0.16),
                   (cx + w * 0.40, bottom), (cx - w * 0.40, bottom)], fill=lerp(main, (0, 0, 0), 0.06))
        d.rounded_rectangle([cx - w * 0.55, top, cx + w * 0.55, top + height * 0.17], radius=40, fill=accent)
        label(d, cx, top + height * 0.56, w * 0.80, height * 0.50, name, accent, accent)
        highlight(img, cx - w * 0.40, top + height * 0.24, 44, height * 0.62, 80)
    elif kind == "box":
        w = height * 0.66
        # 3D side face
        d.polygon([(cx + w / 2, top + height * 0.10), (cx + w / 2 + 74, top),
                   (cx + w / 2 + 74, bottom - height * 0.08), (cx + w / 2, bottom)], fill=dark)
        d.polygon([(cx - w / 2, top + height * 0.10), (cx - w / 2 + 74, top),
                   (cx + w / 2 + 74, top), (cx + w / 2, top + height * 0.10)], fill=light)
        grad_rect(img, [cx - w / 2, top + height * 0.10, cx + w / 2, bottom], light, dark, 26)
        d = ImageDraw.Draw(img, "RGBA")
        label(d, cx, top + height * 0.55, w * 0.86, height * 0.56, name, main, accent)
        highlight(img, cx - w * 0.42, top + height * 0.18, 40, height * 0.70)
    else:  # bag / sack
        w = height * (0.78 if kind == "sack" else 0.68)
        d.polygon([(cx - w / 2, bottom), (cx - w * 0.44, top + height * 0.12),
                   (cx + w * 0.44, top + height * 0.12), (cx + w / 2, bottom)], fill=main)
        grad_rect(img, [cx - w * 0.47, top + height * 0.12, cx + w * 0.47, bottom], light, dark, 54)
        d = ImageDraw.Draw(img, "RGBA")
        d.rounded_rectangle([cx - w * 0.46, top, cx + w * 0.46, top + height * 0.13], radius=30, fill=dark)
        for i in range(9):  # stitched seal
            x = cx - w * 0.40 + i * w * 0.10
            d.line([(x, top + height * 0.035), (x, top + height * 0.095)], fill=(243, 210, 122), width=6)
        label(d, cx, top + height * 0.56, w * 0.84, height * 0.54, name, main, accent)
        highlight(img, cx - w * 0.40, top + height * 0.20, 52, height * 0.68)
    return img


def ingredient_bowl(img, cx, cy, r, colours, seed):
    rnd = random.Random(seed)
    shadow(img, cx, cy + r * 0.62, r * 1.05, r * 0.22, 90)
    d = ImageDraw.Draw(img, "RGBA")
    # mound of ingredient
    d.ellipse([cx - r * 0.90, cy - r * 0.52, cx + r * 0.90, cy + r * 0.22], fill=colours[0])
    for _ in range(340):
        a = rnd.uniform(0, math.pi * 2); rr = math.sqrt(rnd.random())
        x = cx + math.cos(a) * rr * r * 0.86
        y = cy - r * 0.16 + math.sin(a) * rr * r * 0.40
        s = rnd.uniform(7, 17)
        d.ellipse([x - s, y - s * 0.62, x + s, y + s * 0.62],
                  fill=colours[rnd.randrange(len(colours))])
    # brass bowl (half-ellipse body under the rim)
    d.pieslice([cx - r, cy - r * 0.30, cx + r, cy + r * 1.05], start=0, end=180, fill=(190, 138, 54))
    d.pieslice([cx - r * 0.82, cy - r * 0.22, cx + r * 0.82, cy + r * 0.92], start=10, end=170, fill=(222, 176, 88))
    d.ellipse([cx - r, cy - r * 0.30, cx + r, cy + r * 0.30], outline=(150, 102, 34), width=12)
    d.rounded_rectangle([cx - r * 0.34, cy + r * 0.66, cx + r * 0.34, cy + r * 0.82], radius=16, fill=(140, 96, 36))
    # scattered ingredient + leaves on table
    for _ in range(46):
        x = cx + rnd.uniform(-r * 1.9, r * 1.5); y = cy + rnd.uniform(r * 0.72, r * 1.25)
        s = rnd.uniform(6, 14)
        d.ellipse([x - s, y - s * 0.6, x + s, y + s * 0.6], fill=colours[rnd.randrange(len(colours))])
    for i in range(5):
        x = cx - r * (1.25 + i * 0.16); y = cy + r * (0.55 + (i % 2) * 0.22)
        leaf = Image.new("RGBA", (110, 48), (0, 0, 0, 0))
        ImageDraw.Draw(leaf).ellipse([4, 12, 106, 38], fill=(46, 116, 56, 220))
        img.paste(leaf.rotate(24 - i * 13, expand=True), (int(x), int(y)),
                  leaf.rotate(24 - i * 13, expand=True))


def brand_strip(img):
    d = ImageDraw.Draw(img, "RGBA")
    crown(d, 96, 84, 40, (201, 162, 39))
    d.text((152, 84), "KARAN ROYAL FOODS", font=font(46), fill=(122, 22, 40), anchor="lm")
    d.rounded_rectangle([64, S - 118, 700, S - 48], radius=35, fill=(122, 22, 40))
    d.text((382, S - 83), "PURE  •  NATURAL  •  ROYAL", font=font(34), fill=(243, 210, 122), anchor="mm")


def real_pack(slug, height):
    path = os.path.join(TRANSPARENT_DIR, REAL[slug])
    if not os.path.exists(path):
        return None
    im = Image.open(path).convert("RGBA")
    bbox = im.getchannel("A").getbbox()
    if bbox:
        im = im.crop(bbox)
    w = int(im.width * height / im.height)
    return im.resize((w, height), Image.LANCZOS)


def make_scene(slug):
    _name, _kind, _main, _accent, ing, tint = P[slug]
    img = scene_bg(S, S, tint)
    shadow(img, 600, 1300, 360, 62, 120)
    pack = real_pack(slug, 1020) if slug in REAL else None
    if pack is not None:
        img.paste(pack, (600 - pack.width // 2, 1290 - pack.height), pack)
    else:
        draw_pack(img, slug, 600, 1290, 1020)
    ingredient_bowl(img, 1215, 1175, 215, ing, seed=hash(slug) & 0xffff)
    brand_strip(img)
    return img


def make_banner(name, slugs, headline, sub, tint):
    w, h = 2400, 800
    img = scene_bg(w, h, tint)
    d = ImageDraw.Draw(img, "RGBA")
    crown(d, 110, 150, 52, (201, 162, 39))
    d.text((110, 300), headline, font=font(104, serif=True), fill=(122, 22, 40), anchor="lm")
    d.text((114, 420), sub, font=font(52), fill=(110, 70, 30), anchor="lm")
    d.rounded_rectangle([110, 500, 700, 592], radius=46, fill=(122, 22, 40))
    d.text((405, 546), "ORDER NOW  →", font=font(46), fill=(243, 210, 122), anchor="mm")
    xs = [1450, 1850, 2220][:len(slugs)]
    for slug, cx in zip(slugs, xs):
        shadow(img, cx, 668, 190, 34, 110)
        pack = real_pack(slug, 560) if slug in REAL else None
        if pack is not None:
            img.paste(pack, (cx - pack.width // 2, 660 - pack.height), pack)
        else:
            draw_pack(img, slug, cx, 660, 560)
    return img


BANNERS = [
    ("banner-sarso-oil", ["sarso-oil-mustard-oil"], "Sarso Oil", "Kachi ghani • Wholesale rate", (254, 246, 208)),
    ("banner-desi-ghee", ["desi-ghee"], "Desi Ghee", "Pure • Royal taste", (254, 246, 214)),
    ("banner-atta", ["atta-whole-wheat-flour"], "Premium Atta", "5 kg to 10 Ton packs", (253, 243, 222)),
    ("banner-paneer", ["paneer", "cow-milk"], "Fresh Dairy", "Paneer • Milk • Dahi daily", (240, 250, 240)),
    ("banner-pashu-aahar", ["pashu-aahar-pellets", "choker-wheat-bran"], "Pashu Aahar", "Choker • Khal • Pellets", (238, 250, 236)),
    ("banner-dealer-bulk", ["atta-whole-wheat-flour", "basmati-rice", "sarso-oil-mustard-oil"],
     "Dealer Bulk", "Quintal / Ton • ₹5,000 – ₹10 Crore", (250, 240, 222)),
]


def main():
    outs = sys.argv[1:] or [
        os.path.join(ROOT, "backend", "public"),
        os.path.join(ROOT, "website", "public"),
        os.path.join(ROOT, "owner-dashboard", "public"),
    ]
    scenes = {slug: make_scene(slug) for slug in P}
    banners = {n: make_banner(n, s, hl, sub, t) for n, s, hl, sub, t in BANNERS}
    for out in outs:
        pdir = os.path.join(out, "images", "products")
        bdir = os.path.join(out, "images", "banners")
        os.makedirs(pdir, exist_ok=True)
        os.makedirs(bdir, exist_ok=True)
        for slug, img in scenes.items():
            img.save(os.path.join(pdir, slug + ".png"), "JPEG", quality=86)
        for n, img in banners.items():
            img.save(os.path.join(bdir, n + ".jpg"), "JPEG", quality=88)
        print(out, len(scenes), "products,", len(banners), "banners")


if __name__ == "__main__":
    main()
