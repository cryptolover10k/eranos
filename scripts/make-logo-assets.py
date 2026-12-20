#!/usr/bin/env python3
"""Derive Eranos web logo assets from Francis's supplied brand sheet.

Source: brand/eranos-brand-sheet.png (supplied by Francis 2026-12-20).
No redraw, no generation: crops of the sheet only. Transparent versions
unmultiply the linen background; the reversed version recolors grove
pixels to linen and keeps the terracotta bar.
"""
from collections import deque
from pathlib import Path
import shutil

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "brand" / "eranos-brand-sheet.png"
LINEN = np.array([245, 240, 230], float)
GROVE = np.array([30, 59, 48], float)
TERRA = np.array([210, 96, 58], float)

# Bounding boxes measured on the 1536x1024 sheet (inclusive).
CROPS = {
    "app-icon": (108, 515, 297, 704),
    "horizontal-lockup": (475, 575, 903, 645),
    "main-lockup": (178, 100, 1366, 294),
    "main-lockup-tagline": (178, 100, 1366, 368),
    "monochrome-lockup": (1049, 575, 1477, 645),
}


def crop(im, box, pad=0):
    x0, y0, x1, y1 = box
    return im.crop((x0 - pad, y0 - pad, x1 + 1 + pad, y1 + 1 + pad))


def transparent(crop_im, grove_replacement):
    """Unmultiply linen bg; snap foreground to exact brand colors.

    Pixels are classified grove vs terracotta by nearest brand color;
    alpha is solved per pixel from color = a*fg + (1-a)*linen.
    grove_replacement is GROVE for light surfaces, LINEN for reversed.
    """
    px = np.asarray(crop_im.convert("RGB")).astype(float)
    d_grove = ((px - GROVE) ** 2).sum(axis=2)
    d_terra = ((px - TERRA) ** 2).sum(axis=2)
    is_terra = d_terra < d_grove
    fg = np.where(is_terra[..., None], TERRA, GROVE)
    # Least-squares alpha per pixel against its classified foreground.
    num = ((px - LINEN) * (fg - LINEN)).sum(axis=2)
    den = ((fg - LINEN) ** 2).sum(axis=2)
    alpha = np.clip(num / den, 0, 1)
    out_fg = np.where(is_terra[..., None], TERRA, grove_replacement)
    out = np.dstack([out_fg, alpha * 255]).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


def icon_transparent_corners(crop_im):
    """App icon: flood-fill linen connected to the edges to transparent,
    keeping the linen inside the E. Soft alpha on the anti-aliased rim."""
    px = np.asarray(crop_im.convert("RGB")).astype(float)
    h, w, _ = px.shape
    dist = np.abs(px - LINEN).sum(axis=2)
    seen = np.zeros((h, w), bool)
    q = deque()
    for x in range(w):
        q += [(0, x), (h - 1, x)]
    for y in range(h):
        q += [(y, 0), (y, w - 1)]
    while q:
        y, x = q.popleft()
        if seen[y, x] or dist[y, x] > 320:
            continue
        seen[y, x] = True
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and not seen[ny, nx]:
                q.append((ny, nx))
    alpha = np.full((h, w), 255.0)
    alpha[seen] = np.clip((dist[seen] - 10) / 260.0, 0, 1) * 255
    # Rim pixels are anti-aliased grove: snap them to grove, no linen halo.
    fg = px.copy()
    fg[seen] = GROVE
    grove_family = (px[..., 1] > px[..., 0]) & (px[..., 0] < 150)
    fg[grove_family] = GROVE
    out = np.dstack([np.clip(fg, 0, 255), alpha]).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


def save(im, *paths):
    for p in paths:
        p.parent.mkdir(parents=True, exist_ok=True)
        im.save(p)
        print(p.relative_to(ROOT), im.size)


def main():
    sheet = Image.open(SRC).convert("RGB")
    assert sheet.size == (1536, 1024), sheet.size
    brand = ROOT / "brand"
    crops = {name: crop(sheet, box) for name, box in CROPS.items()}
    for name, im in crops.items():
        save(im, brand / f"{name}.png")

    horiz_light = transparent(crops["horizontal-lockup"], GROVE)
    horiz_rev = transparent(crops["horizontal-lockup"], LINEN)
    main_light = transparent(crops["main-lockup"], GROVE)
    main_rev = transparent(crops["main-lockup"], LINEN)
    icon = icon_transparent_corners(crops["app-icon"])

    save(horiz_light, brand / "eranos-lockup.png")
    save(horiz_rev, brand / "eranos-lockup-reversed.png")
    save(main_light, brand / "eranos-main-lockup.png")
    save(main_rev, brand / "eranos-main-lockup-reversed.png")
    save(icon, brand / "eranos-icon.png")

    vol = ROOT / "volunteer" / "assets"
    save(horiz_light, vol / "eranos-lockup.png")
    save(horiz_rev, vol / "eranos-lockup-reversed.png")
    for size in (32, 180, 192, 512):
        save(icon.resize((size, size), Image.LANCZOS), vol / f"icon-{size}.png")

    # Social/OG image: main lockup + tagline crop centred on linen.
    og = Image.new("RGB", (1200, 630), tuple(LINEN.astype(int)))
    tag = crops["main-lockup-tagline"]
    tag = tag.resize((1080, round(1080 * tag.height / tag.width)), Image.LANCZOS)
    og.paste(tag, ((1200 - tag.width) // 2, (630 - tag.height) // 2))
    save(og, vol / "og-image.png", brand / "og-image.png")

    desk = ROOT / "desk-template" / "assets"
    save(horiz_rev, desk / "eranos-lockup-reversed.png")
    save(icon.resize((32, 32), Image.LANCZOS), desk / "icon-32.png")


if __name__ == "__main__":
    main()
