# Brand

Source: `eranos-brand-sheet.png`, the brand sheet Francis supplied on
2026-12-20 (grove `#1E3B30`, terracotta `#D2603A`, linen `#F5F0E6`).
No logo zip/SVGs were supplied, so every asset here is derived from that
image only — crops, background unmultiplying, and grove→linen recoloring
for the reversed lockup. Nothing redrawn, nothing AI-generated.
Regenerate with `python3 scripts/make-logo-assets.py`.

- `app-icon.png`, `horizontal-lockup.png`, `main-lockup.png`,
  `main-lockup-tagline.png`, `monochrome-lockup.png` — raw crops.
- `eranos-lockup.png` — horizontal lockup, transparent, for light surfaces.
- `eranos-lockup-reversed.png` — linen wordmark + terracotta bar,
  transparent, for grove surfaces (sidebar, passport cover, charity desks).
- `eranos-main-lockup{,-reversed}.png` — large lockup, transparent.
- `eranos-icon.png` — app icon, transparent corners (190px source;
  larger web sizes are upscaled from it).
- `og-image.png` — 1200x630 social image (main lockup + tagline on linen).

Web copies live in `volunteer/assets/` and `desk-template/assets/`
(charities inherit them via `scripts/build-charities.mjs`).
