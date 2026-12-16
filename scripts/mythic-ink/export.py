#!/usr/bin/env python3
"""Ink mythic sets, step 3: cut-out PNGs (`cut_set.py` → `fit_frame.py`) → shipped WebPs.

usage: python3 scripts/mythic-ink/export.py <work dir> [verify] [<set key> …]

Reads `<work>/<set>/{frame,flair,pet,eclipse}.png` (set keys s1–s10, m1–m4) and writes
`packages/web/src/assets/mythic/<avatarId>/<part>.webp`. With `verify`, compares instead of
re-encoding each part with the same WebP settings and fails when any shipped file decodes to
something else (a libwebp version change shows up as a small non-zero difference).

- frame: the 8 % box exactly (`fit_frame.py` output, side = 1.16 × the avatar), resized to
  FRAME_PX square.
- glow: the frame's halo for its 7 s glow pulse (the sample's `drop-shadow(0 0 5px glow)` at a
  64 px seat), baked in the set's glow colour from the frame's alpha, GLOW_PX square.
- flair / eclipse: longest side FLAIR_PX / ECLIPSE_PX; a `DOOR_ECLIPSE` set's eclipse ships as two
  equal halves, eclipseLeft / eclipseRight.
- pet: the paper-white halo and faint shadow (design.md §10 item 1, user 2026-12-05) are baked
  in, so the pet reads against any frame corner; the moon pup's ink outline is darkened
  (design.md §11 open item ①). The halo grows from the body only, the padding is the distance it
  reaches (`pet_reach`), and `check_pet` fails the export on a white plate, a cut halo or stray
  pixels. `pet.json` records the body's share of the bitmap for `scene/pets/ink.ts`.
"""
from __future__ import annotations

import io
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

from sets import DOOR_ECLIPSE, OUT, REPO, SETS

FRAME_PX = 512
GLOW_PX = 192
GLOW_BLUR = 5 / (64 * 1.16)  # 5 px of blur on the 74 px frame box of a 64 px seat
# The sample sheet's per-set glow colour (`build_set.py` SETS[...]['glow']).
GLOW = {
    's1': (182, 200, 240), 's2': (154, 240, 255), 's3': (226, 176, 74), 's4': (243, 199, 102),
    's5': (242, 232, 213), 's6': (245, 239, 226), 's7': (166, 185, 74), 's8': (217, 105, 47),
    's9': (137, 199, 203), 's10': (230, 123, 59),
    'm1': (199, 61, 92), 'm2': (233, 184, 95), 'm3': (56, 200, 236), 'm4': (223, 81, 63),
}

FLAIR_PX = 512
ECLIPSE_PX = 384
PET_PX = 256
WEBP = dict(quality=86, alpha_quality=100, method=6)
# Mean premultiplied difference (out of 255) still counted as the same file.
VERIFY_TOLERANCE = 0.5

# Halo and shadow as fractions of the pet's body side (its cut-out's longest side): the sample's
# CSS `drop-shadow(0 0 .5px paper) ×2, (0 0 .8px paper), (0 .6px .8px rgba(0,0,0,.55))` on a
# 22 px box whose pet filled 1 / 1.16 of it.
PAPER = (251, 247, 236)
HALO_SPREAD = 0.052
HALO_BLUR = 0.042
SHADOW_OFFSET = 0.031
SHADOW_BLUR = 0.042
SHADOW_ALPHA = 0.55
# Gaussian kernels stop at this many standard deviations, so the halo and shadow end at an exact
# distance from the body and the padding below is derived from it (`pet_reach`).
GAUSS_TRUNCATE = 3.0
# The pet's body: opaque (alpha ≥ 0.5) regions at least this share of the canvas. Specks, wisps
# of smoke and faint parts draw but grow no halo of their own.
BODY_MIN_AREA = 0.005
# Pet checks (`check_pet`): paper-white (every channel ≥ PAPER_WHITE) opaque regions of the cut
# larger than this share of the canvas are background the cut kept (the white plate this check
# was added for), not highlights.
PAPER_WHITE = 240
PAPER_PLATE_AREA = 0.004
# Generated file: the body's share of the pet bitmap side, read by `scene/pets/ink.ts` so the
# pet's body keeps its size on the seat whatever padding the halo needs.
PET_LAYOUT = 'pet.json'

# Ink outline darkening: pixels darker than the threshold are pulled towards black.
OUTLINE_DARKEN = {'s1': (0.55, 0.5)}  # (luminance threshold 0–1, factor at black)


def fitted_size(image: Image.Image, longest: int) -> tuple[int, int]:
    scale = longest / max(image.size)
    return round(image.width * scale), round(image.height * scale)


def fit(image: Image.Image, longest: int) -> Image.Image:
    return image.resize(fitted_size(image, longest), Image.LANCZOS)


def darken_outline(rgba: np.ndarray, threshold: float, factor: float) -> np.ndarray:
    rgb = rgba[..., :3].astype(np.float32) / 255
    lum = rgb @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
    weight = np.clip((threshold - lum) / threshold, 0, 1)
    scale = 1 - (1 - factor) * weight
    out = rgba.copy()
    out[..., :3] = np.clip(rgb * scale[..., None] * 255, 0, 255).astype(np.uint8)
    return out


def pet_reach() -> float:
    """How far past the body the halo and shadow draw, as a fraction of the body side."""
    halo = HALO_SPREAD + GAUSS_TRUNCATE * HALO_BLUR / 2
    shadow = SHADOW_OFFSET + GAUSS_TRUNCATE * SHADOW_BLUR / 2
    return max(halo, shadow)


def pet_body_px() -> int:
    """The body's longest side on the PET_PX canvas: the canvas less the reach on both sides, one
    pixel short for the distance transform's rounding."""
    return int(PET_PX / (1 + 2 * pet_reach())) - 1


def check_pet(key: str, cut: np.ndarray, out: np.ndarray) -> dict[str, float]:
    """Fail fast on a pet bitmap that would show a white plate: paper-white regions kept by the
    cut, any visible pixel on the canvas edge (the halo cut straight), or visible pixels apart from
    the pet. Returns the metrics logged per pet."""
    pet = f'{key} ({SETS[key]}/pet.webp)'
    canvas = PET_PX * PET_PX
    paper = (cut[..., 3] >= 128) & (cut[..., :3].min(axis=2) >= PAPER_WHITE)
    lab, n = ndimage.label(paper)
    plate = int(ndimage.sum(paper, lab, range(1, n + 1)).max()) if n else 0
    if plate > canvas * PAPER_PLATE_AREA:
        raise SystemExit(f'{pet}: the cut keeps a paper-white region of {plate} px (limit {canvas * PAPER_PLATE_AREA:.0f})')
    alpha = out[..., 3]
    edges = {'top': alpha[0], 'bottom': alpha[-1], 'left': alpha[:, 0], 'right': alpha[:, -1]}
    for edge, line in edges.items():
        if line.max() > 0:
            raise SystemExit(f'{pet}: {int((line > 0).sum())} visible px on the {edge} edge (max alpha {line.max()})')
    _, parts_count = ndimage.label(alpha > 0, structure=np.ones((3, 3)))
    if parts_count != 1:
        raise SystemExit(f'{pet}: visible pixels form {parts_count} separate regions, not one')
    return {'opaque': float((alpha >= 128).mean()), 'paperPlate': plate}


def pet_with_halo(pet: Image.Image, key: str) -> Image.Image:
    rgba = np.asarray(pet.convert('RGBA'))
    if key in OUTLINE_DARKEN:
        rgba = darken_outline(rgba, *OUTLINE_DARKEN[key])
    body_px = pet_body_px()
    pet = fit(Image.fromarray(rgba, 'RGBA'), body_px)
    canvas = Image.new('RGBA', (PET_PX, PET_PX), (0, 0, 0, 0))
    canvas.alpha_composite(pet, ((PET_PX - pet.width) // 2, (PET_PX - pet.height) // 2))
    cut = np.asarray(canvas)
    alpha = cut[..., 3].astype(np.float32) / 255
    opaque = alpha >= 0.5
    lab, n = ndimage.label(opaque)
    sizes = ndimage.sum(opaque, lab, range(1, n + 1))
    body = np.isin(lab, [i + 1 for i in range(n) if sizes[i] >= PET_PX * PET_PX * BODY_MIN_AREA])
    distance = ndimage.distance_transform_edt(~body)
    spread = body_px * HALO_SPREAD
    # Visible parts joined to the body (a faint tail) or reaching into its halo (specks) stay;
    # parts apart from both are dropped.
    parts_lab, _ = ndimage.label(alpha > 0, structure=np.ones((3, 3)))
    near = np.unique(parts_lab[(distance <= spread) & (parts_lab > 0)])
    alpha = np.where(np.isin(parts_lab, near), alpha, 0)
    # Halo: everything within HALO_SPREAD of the body, softened.
    halo = np.clip(1 - (distance - spread), 0, 1)
    halo = ndimage.gaussian_filter(halo, body_px * HALO_BLUR / 2, truncate=GAUSS_TRUNCATE)
    shadow = ndimage.gaussian_filter(body.astype(np.float32), body_px * SHADOW_BLUR / 2, truncate=GAUSS_TRUNCATE) * SHADOW_ALPHA
    shadow = ndimage.shift(shadow, (body_px * SHADOW_OFFSET, 0), order=1)
    layers = np.zeros((PET_PX, PET_PX, 4), dtype=np.float32)

    def over(rgb: tuple[int, int, int] | np.ndarray, a: np.ndarray) -> None:
        colour = np.broadcast_to(np.asarray(rgb, dtype=np.float32) / 255, layers[..., :3].shape)
        out_a = a + layers[..., 3] * (1 - a)
        safe = np.where(out_a > 0, out_a, 1)
        layers[..., :3] = (colour * a[..., None] + layers[..., :3] * layers[..., 3:] * (1 - a[..., None])) / safe[..., None]
        layers[..., 3] = out_a

    over((0, 0, 0), shadow)
    over(PAPER, halo)
    over(cut[..., :3].astype(np.float32), alpha)
    out = np.clip(layers * 255 + 0.5, 0, 255).astype(np.uint8)
    metrics = check_pet(key, cut, out)
    print(f'pet {SETS[key]}: body {body_px} px of {PET_PX}, opaque {metrics["opaque"]:.2f}, paper-white plate {metrics["paperPlate"]} px')
    return Image.fromarray(out, 'RGBA')


def frame_glow(frame: Image.Image, key: str) -> Image.Image:
    alpha = np.asarray(frame.resize((GLOW_PX, GLOW_PX), Image.LANCZOS).getchannel('A'), dtype=np.float32) / 255
    glow = np.clip(ndimage.gaussian_filter(alpha, GLOW_PX * GLOW_BLUR / 2) * 1.6, 0, 1)
    out = np.zeros((GLOW_PX, GLOW_PX, 4), dtype=np.uint8)
    out[..., :3] = GLOW[key]
    out[..., 3] = np.round(glow * 255).astype(np.uint8)
    return Image.fromarray(out, 'RGBA')


def parts(work: Path, key: str) -> dict[str, Image.Image]:
    folder = work / key
    meta = json.loads((folder / 'meta.json').read_text())
    if not meta['frame'].get('fit'):
        raise SystemExit(f'{key}: frame.png is not fit to the 8 % box (run fit_frame.py)')
    frame = Image.open(folder / 'frame.png').convert('RGBA')
    if frame.width != frame.height:
        raise SystemExit(f'{key}: fit frame is {frame.size}, not square')
    result = {
        'frame': frame.resize((FRAME_PX, FRAME_PX), Image.LANCZOS),
        'glow': frame_glow(frame, key),
        'flair': fit(Image.open(folder / 'flair.png').convert('RGBA'), FLAIR_PX),
        'pet': pet_with_halo(Image.open(folder / 'pet.png'), key),
    }
    eclipse = Image.open(folder / 'eclipse.png').convert('RGBA')
    if key in DOOR_ECLIPSE:
        # Two equal halves that part at the seam: an odd fitted width is rounded up to even (under
        # 0.3 % wider) so the seam is the centre and no column is dropped.
        width, height = fitted_size(eclipse, ECLIPSE_PX)
        eclipse = eclipse.resize((width + width % 2, height), Image.LANCZOS)
        mid = eclipse.width // 2
        result['eclipseLeft'] = eclipse.crop((0, 0, mid, eclipse.height))
        result['eclipseRight'] = eclipse.crop((mid, 0, eclipse.width, eclipse.height))
    else:
        result['eclipse'] = fit(eclipse, ECLIPSE_PX)
    return result


def mean_error(a: Image.Image, b: Image.Image) -> float:
    """Mean premultiplied RGBA difference: colour under fully transparent pixels is free (the
    WebP encoder rewrites it), so compare what is actually drawn."""
    if a.size != b.size:
        return float('inf')

    def premultiplied(image: Image.Image) -> np.ndarray:
        rgba = np.asarray(image.convert('RGBA'), dtype=np.float32)
        return np.dstack([rgba[..., :3] * rgba[..., 3:] / 255, rgba[..., 3]])

    return float(np.abs(premultiplied(a) - premultiplied(b)).mean())


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    work = Path(sys.argv[1])
    args = sys.argv[2:]
    verify = 'verify' in args
    keys = [arg for arg in args if arg != 'verify'] or list(SETS)
    if any(key not in SETS for key in keys):
        raise SystemExit(__doc__)

    sizes_path = OUT / 'sizes.json'
    existing = json.loads(sizes_path.read_text()) if verify or set(keys) != set(SETS) else {}
    sizes = existing.copy()
    failed = False
    for key in keys:
        avatar_id = SETS[key]
        target = OUT / avatar_id
        if not verify:
            target.mkdir(parents=True, exist_ok=True)
        sizes[avatar_id] = {}
        for name, image in parts(work, key).items():
            sizes[avatar_id][name] = list(image.size)
            path = target / f'{name}.webp'
            if verify:
                encoded = io.BytesIO()
                image.save(encoded, 'WEBP', **WEBP)
                error = mean_error(Image.open(encoded), Image.open(path))
                status = 'ok' if error < VERIFY_TOLERANCE else 'DIFF'
                failed |= status != 'ok'
                print(f'{status} {path.relative_to(REPO)} mean |Δ| {error:.2f}/255')
            else:
                image.save(path, 'WEBP', **WEBP)
                print(f'{path.relative_to(REPO)} {image.size} {path.stat().st_size // 1024} KB')
    layout_path = OUT / PET_LAYOUT
    layout = {'bodyFraction': pet_body_px() / PET_PX}
    if verify:
        if json.loads(layout_path.read_text()) != layout:
            print(f'DIFF {layout_path.relative_to(REPO)}')
            failed = True
        if existing != sizes:
            print(f'DIFF {sizes_path.relative_to(REPO)}')
            failed = True
    else:
        sizes_path.write_text(json.dumps(sizes, indent=2) + '\n')
        layout_path.write_text(json.dumps(layout, indent=2) + '\n')
    if failed:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
