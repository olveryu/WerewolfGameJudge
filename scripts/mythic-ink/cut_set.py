#!/usr/bin/env python3
"""Ink mythic sets, step 1: cut one set's four parts off their white background.

usage: python3 scripts/mythic-ink/cut_set.py <work dir> <set key> [<set key> …]

Reads the archived generations `assets/mythic/raw/<avatarId>/{frame,flair,eclipse,pet}.webp`
(1600², white background; prompts in `prompts.md`) and writes `<work>/<set>/<part>.png` (longest
side 700) plus `meta.json`. frame / flair / eclipse: whole-image white key; pet: flood from the
border (keeps white fur). Frame meta: the crop origin and the frame hole measured on the cut;
`fit_frame.py` places the frame by `holes.json` (the hole on the 0–1000 raw image), the one record
of every set's hole, and stops on a set missing there with this measurement to check and add.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

from keying import flood, key_enclosed_white, soft
from sets import RAW, SETS

# Flair top fades (raw 1600 px rows y0 → y1 from clear to opaque): a puppet string or chain drawn
# too tall would squeeze the flair narrow, so only the part near the figure is kept.
FADE_TOP = {('s5', 'flair'): (760, 880), ('s7', 'flair'): (840, 940), ('m1', 'flair'): (880, 1040), ('m2', 'frame'): (170, 225)}
# Pets: large white areas enclosed by lines (the bell sprite's sound-wave disc) that the border
# flood cannot reach are keyed once more by area; only for pets without large white fur.
PET_ENCLOSED_WHITE = {'s6'}
# Wordless seals: in this raw 1600 px search area (x0, y0, x1, y1) the red pixels' bounding box
# is filled solid (the generator carves fake seal script; the sets carry no writing).
SEAL = {('m4', 'frame'): (0, 1280, 300, 1600), ('m4', 'flair'): (1440, 980, 1600, 1120)}
JOBS = {'frame': 'key', 'flair': 'key', 'eclipse': 'key', 'pet': 'flood'}


def cut(set_key: str, out: Path) -> None:
    meta = {}
    for key, mode in JOBS.items():
        f = RAW / SETS[set_key] / f'{key}.webp'
        a = np.asarray(Image.open(f).convert('RGB'))
        s = soft(a)
        if mode == 'key':
            alpha = s
        else:
            alpha = flood(a)
            if set_key in PET_ENCLOSED_WHITE:
                alpha = key_enclosed_white(a, alpha, 0.004)
        if (set_key, key) in FADE_TOP:
            fy0, fy1 = FADE_TOP[(set_key, key)]
            ramp = np.clip((np.arange(a.shape[0], dtype=np.float32) - fy0) / (fy1 - fy0), 0, 1)
            alpha = alpha * ramp[:, None]
        if (set_key, key) in SEAL:
            rx0, ry0, rx1, ry1 = SEAL[(set_key, key)]
            reg = a[ry0:ry1, rx0:rx1].astype(int)
            red = (reg[..., 0] > 150) & (reg[..., 1] < 120) & (reg[..., 2] < 120)
            ys, xs = np.where(red)
            bx0, by0, bx1, by1 = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
            col = np.median(reg[red], axis=0).astype(np.uint8)
            a = a.copy()
            a[ry0 + by0:ry0 + by1, rx0 + bx0:rx0 + bx1] = col
            alpha = alpha.copy()
            alpha[ry0 + by0:ry0 + by1, rx0 + bx0:rx0 + bx1] = 1.0
        rgba = np.dstack([a, (alpha * 255).astype(np.uint8)])
        im = Image.fromarray(rgba, 'RGBA')
        op = alpha > 0.45
        lab0, n0 = ndimage.label(op)
        if n0:
            sz0 = ndimage.sum(op, lab0, range(1, n0 + 1))
            op = np.isin(lab0, [i + 1 for i in range(n0) if sz0[i] >= 400])
        ys0, xs0 = np.where(op)
        pad = 12
        x0, y0 = max(xs0.min() - pad, 0), max(ys0.min() - pad, 0)
        x1, y1 = min(xs0.max() + pad, a.shape[1]), min(ys0.max() + pad, a.shape[0])
        im = im.crop((x0, y0, x1, y1))
        x0, y0, x1, y1 = map(int, (x0, y0, x1, y1))
        m = {'src': f'{SETS[set_key]}/{f.name}', 'w': x1 - x0, 'h': y1 - y0}
        if key == 'frame':
            opc = op[y0:y1, x0:x1]
            H, W = opc.shape
            def run(line, start, step):
                i = start
                while 0 <= i < len(line) and not line[i]:
                    i += step
                return i
            cx, cy = W // 2, int(H * 0.55)
            Ls, Rs, Ts, Bs = [], [], [], []
            for d in (-0.12, -0.06, 0, 0.06, 0.12):
                row = opc[int(cy + d * H)]
                Ls.append(run(row, cx, -1)); Rs.append(run(row, cx, 1))
                col = opc[:, int(cx + d * W)]
                Ts.append(run(col, cy, -1)); Bs.append(run(col, cy, 1))
            L, R, T, B = (float(np.median(v)) for v in (Ls, Rs, Ts, Bs))
            m['hole'] = [L / W, T / H, (R - L) / W, (B - T) / H]
            m['crop'] = [x0, y0]
        scale = 700 / max(im.size)
        im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
        im.save(out / f'{key}.png', optimize=True)
        meta[key] = m
        print(key, m)
    (out / 'meta.json').write_text(json.dumps(meta, indent=1))


def main() -> None:
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    work = Path(sys.argv[1])
    for key in sys.argv[2:]:
        out = work / key
        out.mkdir(parents=True, exist_ok=True)
        cut(key, out)


if __name__ == '__main__':
    main()
