#!/usr/bin/env python3
"""Carry a 512-level post-cutout fix up to the 1024 replay. #546 fixed five portraits at 512 after the
cut-out (awakenedGargoyle, dancer, psychic, sequencePrince: a white-blob removal script that never
entered the repo; blank: a manual opaque fill); only their committed 512 results remain.
The accepted repo 512 is the record of the fix: where its alpha is far below the 512-downscaled replay,
the fix cleared background; far above, it filled opaque. Those masks are upscaled and applied at 1024:
cleared pixels -> alpha 0 (only on near-white, as the blob removal did);
filled pixels -> alpha 255 with the source painting's own colour.
Usage: transfer1024.py <replay1024.png> <repo512.webp> <raw source> <out1024.webp|.png>
Output: .webp is the shipped encoding, WebP quality 80. Byte-identical output needs the versions
README pins: Pillow 13.0.0, libwebp 1.6.0."""
import sys, numpy as np
from PIL import Image
rep, repo, raw, dst = sys.argv[1:5]
im = np.array(Image.open(rep).convert("RGBA")).astype(np.int16)
r512 = np.array(Image.open(rep).convert("RGBA").resize((512, 512), Image.LANCZOS))[..., 3].astype(int)
g512 = np.array(Image.open(repo).convert("RGBA"))[..., 3].astype(int)
d = g512 - r512
up = lambda m: np.array(Image.fromarray((m * 255).astype(np.uint8)).resize((1024, 1024), Image.BILINEAR)) > 127
rgb = im[..., :3]; a = im[..., 3].copy()
kill = up(d < -40) & (rgb.min(-1) > 200)
fill = up(d > 40)
src = Image.open(raw).convert("RGB"); src.thumbnail((1024, 1024), Image.LANCZOS); src = np.array(src).astype(np.int16)
# A hard edge on the cleared pixels measured closest to the accepted 512 (a soft edge drifted further).
a2 = a.copy(); a2[kill] = 0
a2[fill] = 255; rgb[fill] = src[fill]
im[..., :3] = rgb; im[..., 3] = a2
out = Image.fromarray(im.astype(np.uint8))
out.save(dst, "WEBP", quality=80) if dst.endswith(".webp") else out.save(dst)
print("kill", int(kill.sum()), "fill", int(fill.sum()))
