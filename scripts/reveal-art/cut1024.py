#!/usr/bin/env python3
"""The #546 portrait cut-out, replayed at 1024: the identity reveal's card portraits.

#546 cut every generated portrait out at 1024px (rembg u2netp mask, white keyed out near the edge)
and only then downscaled to the committed 512px; this is that pipeline line for line minus the
final downscale, so a 1024px card portrait is the same painting as its 512px portrait. See README.
Usage: cut1024.py <src> <out1024.webp|.png> [thr=238]
Output: .webp is the shipped encoding, WebP quality 80 as scripts/process_avatars.py; .png is
lossless, the input of transfer1024.py. Byte-identical output needs the versions README pins:
Pillow 13.0.0, libwebp 1.6.0."""
import sys
import numpy as np
from PIL import Image, ImageFilter
from rembg import remove, new_session
BAND = 6
src, dst = sys.argv[1], sys.argv[2]
thr = float(sys.argv[3]) if len(sys.argv) > 3 else 238.0
im = Image.open(src).convert("RGB")
im.thumbnail((1024, 1024), Image.LANCZOS)
mask = np.array(remove(im, session=new_session("u2netp"), only_mask=True)).astype(float) / 255.0
rgb = np.array(im).astype(float)
key = np.clip((thr - rgb.min(axis=2)) / (thr - 150.0), 0.0, 1.0)
bg = Image.fromarray(((mask < 0.1) * 255).astype(np.uint8))
band = np.array(bg.filter(ImageFilter.MaxFilter(2 * BAND + 1))) > 0
a = np.where(band, key, np.maximum(mask, key))
safe = np.maximum(a, 1e-3)[..., None]
col = np.clip((rgb - 255.0 * (1.0 - a[..., None])) / safe, 0, 255)
o = Image.fromarray(np.dstack([col, a * 255.0]).astype(np.uint8), "RGBA")
o.save(dst, "WEBP", quality=80) if dst.endswith(".webp") else o.save(dst)
print(dst, o.size)
